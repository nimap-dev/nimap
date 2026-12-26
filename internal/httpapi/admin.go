package httpapi

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"uuid"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/ridge-sh/kit/pwhash"
	"github.com/ridge-sh/kit/slicex"

	"github.com/nimap-dev/nimap/internal/auth"
	"github.com/nimap-dev/nimap/internal/db/gen"
	"github.com/nimap-dev/nimap/internal/httpapi/apitypes"
)

type UserIDInput struct {
	ID uuid.UUID `path:"id"`
}

type UserIdentityInput struct {
	ID         uuid.UUID `path:"id"`
	IdentityID uuid.UUID `path:"identityId"`
}

type CreateUserInput struct {
	Body struct {
		Username string        `json:"username" minLength:"3" maxLength:"100" example:"admin" doc:"Account username"`
		Email    string        `json:"email" format:"email" doc:"Account email address"`
		Password string        `json:"password" minLength:"8" doc:"Initial account password"`
		Role     apitypes.Role `json:"role" doc:"Role the account starts with"`
	}
}

type UpdateUserInput struct {
	ID   uuid.UUID `path:"id"`
	Body struct {
		Username string `json:"username" minLength:"3" maxLength:"100" doc:"New account username"`
		Email    string `json:"email" format:"email" doc:"New account email address"`
	}
}

type UpdateUserRoleInput struct {
	ID   uuid.UUID `path:"id"`
	Body struct {
		Role apitypes.Role `json:"role" doc:"Role to move the account to"`
	}
}

type ResetUserPasswordInput struct {
	ID   uuid.UUID `path:"id"`
	Body struct {
		NewPassword string `json:"newPassword" minLength:"8" doc:"New account password"`
	}
}

type ListUsersOutput struct {
	Body []User
}

// RegisterAdmin mounts the account-administration operations on the huma API.
func RegisterAdmin(api huma.API, q *gen.Queries, pool *pgxpool.Pool) {
	huma.Register(api, huma.Operation{
		OperationID: "list-users",
		Method:      http.MethodGet,
		Path:        "/api/admin/users",
		Summary:     "Returns all user accounts",
		Tags:        []string{"admin"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.ManageUsers, requireSessionMetaKey: true},
	}, func(ctx context.Context, _ *struct{}) (*ListUsersOutput, error) {
		users, err := q.ListUsers(ctx)
		if err != nil {
			return nil, huma.Error500InternalServerError("user list failed")
		}

		identities, err := identitiesByUser(ctx, q)
		if err != nil {
			return nil, huma.Error500InternalServerError("user list failed")
		}

		return &ListUsersOutput{Body: slicex.Map(users, func(user gen.ListUsersRow) User {
			return userResponse(gen.GetUserByIDRow(user), identities[user.ID])
		})}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "get-user",
		Method:      http.MethodGet,
		Path:        "/api/admin/users/{id}",
		Summary:     "Returns the user account with the provided id",
		Tags:        []string{"admin"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.ManageUsers, requireSessionMetaKey: true},
	}, func(ctx context.Context, in *UserIDInput) (*UserOutput, error) {
		user, err := q.GetUserByID(ctx, in.ID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error404NotFound("user not found")
			}
			return nil, huma.Error500InternalServerError("could not load user")
		}

		identities, err := userIdentities(ctx, q, user.ID)
		if err != nil {
			return nil, huma.Error500InternalServerError("could not load user")
		}

		return &UserOutput{Body: userResponse(user, identities)}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID:   "create-user",
		Method:        http.MethodPost,
		Path:          "/api/admin/users",
		Summary:       "Creates a user account",
		Tags:          []string{"admin"},
		DefaultStatus: http.StatusCreated,
		Metadata:      map[string]any{requirePermissionMetaKey: auth.ManageUsers, requireSessionMetaKey: true},
	}, func(ctx context.Context, in *CreateUserInput) (*UserOutput, error) {
		roleID, ok := auth.RoleID(string(in.Body.Role))
		if !ok {
			return nil, huma.Error422UnprocessableEntity("unknown role")
		}

		hash, err := pwhash.Hash(in.Body.Password)
		if err != nil {
			return nil, huma.Error500InternalServerError("user creation failed")
		}

		tx, err := pool.Begin(ctx)
		if err != nil {
			return nil, huma.Error500InternalServerError("user creation failed")
		}
		defer tx.Rollback(ctx)
		qtx := q.WithTx(tx)

		user, err := qtx.CreateUser(ctx, gen.CreateUserParams{
			Username:     strings.TrimSpace(in.Body.Username),
			Email:        strings.TrimSpace(in.Body.Email),
			PasswordHash: &hash,
			RoleID:       roleID,
		})
		if err != nil {
			if invalid := userConstraintError(err); invalid != nil {
				return nil, invalid
			}
			return nil, huma.Error500InternalServerError("user creation failed")
		}

		role, _ := auth.RoleName(user.RoleID)

		actorID, _ := UserIDFromContext(ctx)
		if err := auth.RecordSecurityEvent(ctx, qtx, auth.SecurityEvent{
			Kind:    gen.AuthSecurityEventKindUserCreated,
			UserID:  user.ID,
			ActorID: actorID,
			Details: auth.SecurityEventDetails{Changes: []auth.SecurityEventChange{{Field: "role", After: role}}},
		}); err != nil {
			return nil, huma.Error500InternalServerError("user creation failed")
		}
		if err := tx.Commit(ctx); err != nil {
			return nil, huma.Error500InternalServerError("user creation failed")
		}

		identities, err := userIdentities(ctx, q, user.ID)
		if err != nil {
			return nil, huma.Error500InternalServerError("could not load user")
		}

		return &UserOutput{Body: userResponse(gen.GetUserByIDRow{
			ID:          user.ID,
			Username:    user.Username,
			Email:       user.Email,
			RoleID:      user.RoleID,
			CreatedAt:   user.CreatedAt,
			UpdatedAt:   user.UpdatedAt,
			Role:        role,
			HasPassword: user.HasPassword,
		}, identities)}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-user",
		Method:      http.MethodPut,
		Path:        "/api/admin/users/{id}",
		Summary:     "Updates the username and email of the account with the provided id",
		Tags:        []string{"admin"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.ManageUsers, requireSessionMetaKey: true},
	}, func(ctx context.Context, in *UpdateUserInput) (*UserOutput, error) {
		if err := forbidSelf(ctx, in.ID); err != nil {
			return nil, err
		}

		user, err := updateUserAccount(ctx, q, pool, gen.UpdateUserAccountParams{
			ID:       in.ID,
			Username: strings.TrimSpace(in.Body.Username),
			Email:    strings.TrimSpace(in.Body.Email),
		})
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error404NotFound("user not found")
			}

			if invalid := userConstraintError(err); invalid != nil {
				return nil, invalid
			}

			return nil, huma.Error500InternalServerError("user update failed")
		}

		identities, err := userIdentities(ctx, q, user.ID)
		if err != nil {
			return nil, huma.Error500InternalServerError("could not load user")
		}

		return &UserOutput{Body: userResponse(gen.GetUserByIDRow(user), identities)}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-user-role",
		Method:      http.MethodPatch,
		Path:        "/api/admin/users/{id}/role",
		Summary:     "Changes the role of the account with the provided id",
		Tags:        []string{"admin"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.ManageUsers, requireSessionMetaKey: true},
	}, func(ctx context.Context, in *UpdateUserRoleInput) (*UserOutput, error) {
		if err := forbidSelf(ctx, in.ID); err != nil {
			return nil, err
		}

		roleID, ok := auth.RoleID(string(in.Body.Role))
		if !ok {
			return nil, huma.Error422UnprocessableEntity("unknown role")
		}

		if roleID != auth.RoleAdminID {
			if err := keepLastAdmin(ctx, q, in.ID); err != nil {
				return nil, err
			}
		}

		tx, err := pool.Begin(ctx)
		if err != nil {
			return nil, huma.Error500InternalServerError("role change failed")
		}
		defer tx.Rollback(ctx)
		qtx := q.WithTx(tx)

		before, err := qtx.GetUserByID(ctx, in.ID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error404NotFound("user not found")
			}
			return nil, huma.Error500InternalServerError("role change failed")
		}

		user, err := qtx.UpdateUserRole(ctx, gen.UpdateUserRoleParams{
			ID:     in.ID,
			RoleID: roleID,
		})
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error404NotFound("user not found")
			}

			if invalid := userConstraintError(err); invalid != nil {
				return nil, invalid
			}

			return nil, huma.Error500InternalServerError("role change failed")
		}

		if before.Role != user.Role {
			actorID, _ := UserIDFromContext(ctx)
			if err := auth.RecordSecurityEvent(ctx, qtx, auth.SecurityEvent{
				Kind:    gen.AuthSecurityEventKindRoleChanged,
				UserID:  user.ID,
				ActorID: actorID,
				Details: auth.SecurityEventDetails{Changes: []auth.SecurityEventChange{{Field: "role", Before: before.Role, After: user.Role}}},
			}); err != nil {
				return nil, huma.Error500InternalServerError("role change failed")
			}
		}
		if err := tx.Commit(ctx); err != nil {
			return nil, huma.Error500InternalServerError("role change failed")
		}

		identities, err := userIdentities(ctx, q, user.ID)
		if err != nil {
			return nil, huma.Error500InternalServerError("could not load user")
		}

		return &UserOutput{Body: userResponse(gen.GetUserByIDRow(user), identities)}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID:   "reset-user-password",
		Method:        http.MethodPatch,
		Path:          "/api/admin/users/{id}/password",
		Summary:       "Sets a new password on the account with the provided id",
		Tags:          []string{"admin"},
		DefaultStatus: http.StatusNoContent,
		Metadata:      map[string]any{requirePermissionMetaKey: auth.ManageUsers, requireSessionMetaKey: true},
	}, func(ctx context.Context, in *ResetUserPasswordInput) (*struct{}, error) {
		if err := forbidSelf(ctx, in.ID); err != nil {
			return nil, err
		}

		if _, err := q.GetUserRoleID(ctx, in.ID); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error404NotFound("user not found")
			}
			return nil, huma.Error500InternalServerError("password reset failed")
		}

		hash, err := pwhash.Hash(in.Body.NewPassword)
		if err != nil {
			return nil, huma.Error500InternalServerError("password reset failed")
		}

		tx, err := pool.Begin(ctx)
		if err != nil {
			return nil, huma.Error500InternalServerError("password reset failed")
		}
		defer tx.Rollback(ctx)
		qtx := q.WithTx(tx)

		if err := qtx.UpdateUserPasswordHash(ctx, gen.UpdateUserPasswordHashParams{
			ID:           in.ID,
			PasswordHash: &hash,
		}); err != nil {
			return nil, huma.Error500InternalServerError("password reset failed")
		}

		actorID, _ := UserIDFromContext(ctx)
		if err := auth.RecordSecurityEvent(ctx, qtx, auth.SecurityEvent{
			Kind:    gen.AuthSecurityEventKindPasswordReset,
			UserID:  in.ID,
			ActorID: actorID,
		}); err != nil {
			return nil, huma.Error500InternalServerError("password reset failed")
		}
		if err := tx.Commit(ctx); err != nil {
			return nil, huma.Error500InternalServerError("password reset failed")
		}

		return nil, nil
	})

	huma.Register(api, huma.Operation{
		OperationID:   "unlink-user-identity",
		Method:        http.MethodDelete,
		Path:          "/api/admin/users/{id}/identities/{identityId}",
		Summary:       "Unlinks a single sign-on account from the user",
		Description:   "The user can no longer log in with that account. Logging in with it again is treated as a first login: it may be linked anew by email, or refused.",
		Tags:          []string{"admin"},
		DefaultStatus: http.StatusNoContent,
		Metadata:      map[string]any{requirePermissionMetaKey: auth.ManageUsers, requireSessionMetaKey: true},
	}, func(ctx context.Context, in *UserIdentityInput) (*struct{}, error) {
		if err := forbidSelf(ctx, in.ID); err != nil {
			return nil, err
		}

		tx, err := pool.Begin(ctx)
		if err != nil {
			return nil, huma.Error500InternalServerError("unlinking failed")
		}
		defer tx.Rollback(ctx)
		qtx := q.WithTx(tx)

		identity, err := qtx.DeleteUserIdentity(ctx, gen.DeleteUserIdentityParams{
			ID:     in.IdentityID,
			UserID: in.ID,
		})
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error404NotFound("identity not found")
			}
			return nil, huma.Error500InternalServerError("unlinking failed")
		}

		details := auth.SecurityEventDetails{Issuer: identity.Issuer}
		if identity.Email != nil {
			details.Email = *identity.Email
		}
		actorID, _ := UserIDFromContext(ctx)
		if err := auth.RecordSecurityEvent(ctx, qtx, auth.SecurityEvent{
			Kind:    gen.AuthSecurityEventKindIdentityUnlinked,
			UserID:  in.ID,
			ActorID: actorID,
			Details: details,
		}); err != nil {
			return nil, huma.Error500InternalServerError("unlinking failed")
		}
		if err := tx.Commit(ctx); err != nil {
			return nil, huma.Error500InternalServerError("unlinking failed")
		}

		return nil, nil
	})

	huma.Register(api, huma.Operation{
		OperationID:   "delete-user",
		Method:        http.MethodDelete,
		Path:          "/api/admin/users/{id}",
		Summary:       "Deletes the user account with the provided id",
		Tags:          []string{"admin"},
		DefaultStatus: http.StatusNoContent,
		Metadata:      map[string]any{requirePermissionMetaKey: auth.ManageUsers, requireSessionMetaKey: true},
	}, func(ctx context.Context, in *UserIDInput) (*struct{}, error) {
		if err := forbidSelf(ctx, in.ID); err != nil {
			return nil, err
		}

		if err := keepLastAdmin(ctx, q, in.ID); err != nil {
			return nil, err
		}

		tx, err := pool.Begin(ctx)
		if err != nil {
			return nil, huma.Error500InternalServerError("user deletion failed")
		}
		defer tx.Rollback(ctx)
		qtx := q.WithTx(tx)

		actorID, _ := UserIDFromContext(ctx)
		if err := auth.RecordSecurityEvent(ctx, qtx, auth.SecurityEvent{
			Kind:    gen.AuthSecurityEventKindUserDeleted,
			UserID:  in.ID,
			ActorID: actorID,
		}); err != nil {
			return nil, huma.Error500InternalServerError("user deletion failed")
		}

		affected, err := qtx.DeleteUser(ctx, in.ID)
		if err != nil {
			return nil, huma.Error500InternalServerError("user deletion failed")
		}

		if affected == 0 {
			return nil, huma.Error404NotFound("user not found")
		}

		if err := tx.Commit(ctx); err != nil {
			return nil, huma.Error500InternalServerError("user deletion failed")
		}

		return nil, nil
	})
}

// forbidSelf refuses an admin action aimed at the admin's own account.
func forbidSelf(ctx context.Context, target uuid.UUID) error {
	actor, ok := UserIDFromContext(ctx)
	if ok && actor == target {
		return huma.Error403Forbidden(
			"an admin cannot change their own account here, use account settings",
		)
	}

	return nil
}

// keepLastAdmin refuses to demote or delete the only remaining admin.
func keepLastAdmin(ctx context.Context, q *gen.Queries, target uuid.UUID) error {
	roleID, err := q.GetUserRoleID(ctx, target)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return huma.Error404NotFound("user not found")
		}
		return huma.Error500InternalServerError("could not load user")
	}

	if roleID != auth.RoleAdminID {
		return nil
	}

	admins, err := q.CountUsersWithRole(ctx, auth.RoleAdminID)
	if err != nil {
		return huma.Error500InternalServerError("could not count admins")
	}

	if admins <= 1 {
		return huma.Error409Conflict(
			"this is the last admin account, promote another before changing it",
		)
	}

	return nil
}
