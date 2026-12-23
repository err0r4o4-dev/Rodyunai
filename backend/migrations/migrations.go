// Package migrations embeds the SQL files so the server binary can apply them.
package migrations

import "embed"

// Files holds every migration. They are applied in file name order.
//
//go:embed *.sql
var Files embed.FS
