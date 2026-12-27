-- name: ListSurveys :many
SELECT s.*
FROM surveys.surveys s
WHERE s.tenant_id = @tenant_id
  AND (s.responsible_id = @user_id::bigint
       OR EXISTS (SELECT 1 FROM surveys.viewers v WHERE v.tenant_id = s.tenant_id AND v.survey_id = s.id AND v.user_id = @user_id::bigint))
ORDER BY s.created_at DESC, s.id;

-- name: GetSurvey :one
SELECT * FROM surveys.surveys WHERE tenant_id = $1 AND id = $2;

-- name: ShareSurvey :one
SELECT * FROM surveys.surveys WHERE tenant_id = $1 AND id = $2 FOR SHARE;

-- name: LockSurvey :one
SELECT * FROM surveys.surveys WHERE tenant_id = $1 AND id = $2 FOR NO KEY UPDATE;

-- name: CreateSurvey :one
INSERT INTO surveys.surveys (id, tenant_id, responsible_id, department, name, description, multiple_choice, mandatory, target_groups, anonymous)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
RETURNING *;

-- name: UpdateSurvey :one
UPDATE surveys.surveys
SET department = $3, name = $4, description = $5, multiple_choice = $6, mandatory = $7, target_groups = $8, anonymous = $9, version = version + 1
WHERE tenant_id = $1 AND id = $2
RETURNING *;

-- name: StartSurvey :one
UPDATE surveys.surveys SET started_at = @started_at::timestamptz, deadline = @deadline::date, token = @token, version = version + 1
WHERE tenant_id = @tenant_id AND id = @id
RETURNING *;

-- name: TouchSurvey :one
UPDATE surveys.surveys SET version = version + 1 WHERE tenant_id = $1 AND id = $2 RETURNING *;

-- name: ListSurveyOptions :many
SELECT * FROM surveys.options WHERE tenant_id = @tenant_id AND survey_id = ANY(@survey_ids::uuid[]) ORDER BY survey_id, position;

-- name: DeleteSurveyOptions :exec
DELETE FROM surveys.options WHERE tenant_id = $1 AND survey_id = $2;

-- name: AddSurveyOption :exec
INSERT INTO surveys.options (id, tenant_id, survey_id, position, label) VALUES ($1, $2, $3, $4, $5);

-- name: ListSurveyViewers :many
SELECT survey_id, user_id FROM surveys.viewers WHERE tenant_id = @tenant_id AND survey_id = ANY(@survey_ids::uuid[]) ORDER BY survey_id, user_id;

-- name: DeleteSurveyViewers :exec
DELETE FROM surveys.viewers WHERE tenant_id = $1 AND survey_id = $2;

-- name: AddSurveyViewers :exec
INSERT INTO surveys.viewers (tenant_id, survey_id, user_id)
SELECT @tenant_id, @survey_id, unnest(@user_ids::bigint[]);

-- name: AddSurveyParticipant :exec
INSERT INTO surveys.participants (id, tenant_id, survey_id, member_id, target_groups) VALUES ($1, $2, $3, $4, $5);

-- name: CountSurveyParticipants :many
SELECT survey_id, count(*) AS participants
FROM surveys.participants
WHERE tenant_id = @tenant_id AND survey_id = ANY(@survey_ids::uuid[])
GROUP BY survey_id;

-- name: ListSurveyReminders :many
SELECT * FROM surveys.reminders WHERE tenant_id = @tenant_id AND survey_id = ANY(@survey_ids::uuid[]) ORDER BY survey_id, number;

-- name: AddSurveyReminder :exec
INSERT INTO surveys.reminders (tenant_id, survey_id, number, sent_at, sent_by) VALUES ($1, $2, $3, $4, $5);

-- name: ListSurveyParticipants :many
SELECT * FROM surveys.participants WHERE tenant_id = $1 AND survey_id = $2 ORDER BY id;

-- name: ShareSurveyByToken :one
SELECT * FROM surveys.surveys WHERE tenant_id = $1 AND token = $2 FOR SHARE;

-- name: AddSurveyAnswer :exec
INSERT INTO surveys.answers (id, tenant_id, survey_id, participant_id, assigned_by_hand, name, email, received_at)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8);

-- name: AddSurveyAnswerOptions :exec
INSERT INTO surveys.answer_options (tenant_id, survey_id, answer_id, option_id)
SELECT @tenant_id, @survey_id, @answer_id, unnest(@option_ids::uuid[]);

-- name: ListSurveyAnswers :many
SELECT * FROM surveys.answers WHERE tenant_id = @tenant_id AND survey_id = ANY(@survey_ids::uuid[]) ORDER BY received_at, id;

-- name: ListSurveyAnswerOptions :many
SELECT a.answer_id, a.option_id
FROM surveys.answer_options a
JOIN surveys.options o ON o.tenant_id = a.tenant_id AND o.id = a.option_id
WHERE a.tenant_id = $1 AND a.survey_id = $2
ORDER BY o.position;

-- name: AssignSurveyAnswers :exec
UPDATE surveys.answers SET participant_id = @participant_id, assigned_by_hand = @by_hand WHERE tenant_id = @tenant_id AND id = ANY(@ids::uuid[]);
