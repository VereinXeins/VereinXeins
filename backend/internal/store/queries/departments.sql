-- name: CreateDepartment :one
INSERT INTO departments (tenant_id, key, name, standard) VALUES ($1, $2, $3, $4) RETURNING *;
