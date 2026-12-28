-- name: ListChannels :many
SELECT * FROM tenant_channels WHERE tenant_id = $1;

-- name: SaveChannel :exec
INSERT INTO tenant_channels (tenant_id, channel, used, note, version) VALUES ($1, $2, $3, $4, $5)
ON CONFLICT (tenant_id, channel) DO UPDATE SET used = excluded.used, note = excluded.note, version = excluded.version;
