# API Reference

Complete reference for all REST API endpoints in the Tournament App.

## Authentication

Most endpoints require authentication via JWT token stored in an HTTP-only cookie named `token`.

| Status Code | Meaning |
|-------------|---------|
| `401`       | No valid session (missing or expired token) |
| `403`       | Insufficient permissions (not admin role) |

## Ids

Tournament, pool and round ids in URL paths must be a positive 32-bit integer written as plain decimal digits with no sign, spaces or leading zeros (`7`, not `007`, `+7`, `7.0`, `1e3` or `0x7`). Anything else gets `400` before any database query; the tournament page answers `404`. Admin-only routes check the session first, so a caller without access gets `401`/`403` whatever the id.

A tournament id in a JSON body (`tournamentId`, or `tournament_id` for matches) must be a JSON number that is a positive 32-bit integer; a string, fraction, `0`, negative or missing id gets `400` `Invalid tournament ID`.

---

## Player Endpoints

### POST `/api/newplayer`

Create a new player and add them to a tournament.

**Auth**: Admin required

**Request Body**:
```json
{
  "name": "PlayerName",
  "tournamentId": 5
}
```

**Response** `200`:
```json
{
  "name": "PlayerName",
  "matches": []
}
```

**Errors**: `400` invalid tournament id or the player couldn't be added, `401` no session, `403` not admin, `404` tournament not found, `422` unparseable body, `500` missing name or the tournament lookup failed

---

### POST `/api/addplayer`

Add an existing player to a tournament (with optional pool assignment for round-robin).

**Auth**: Admin required

**Request Body**:
```json
{
  "name": "PlayerName",
  "tournamentId": 5,
  "poolId": 2
}
```

`poolId` is optional. Set it for round-robin tournaments to assign the player to a pool.

**Response** `200`: Player object

**Errors**: `400` invalid body, missing name, invalid tournament id or the player couldn't be added, `401` no session, `403` not admin, `404` tournament not found, `500` the tournament lookup failed

---

### POST `/api/removeplayer`

Remove a player from a tournament.

**Auth**: Admin required

**Request Body**:
```json
{
  "name": "PlayerName",
  "tournamentId": 5
}
```

**Response** `200`: Confirmation

**Errors**: `400` invalid body or tournament id, `403` unauthorized, `404` the player isn't in the tournament (`No players deleted`), `500` missing name or the delete failed

---

### GET `/api/tournament/[tournamentId]/players`

Fetch all players for a tournament, including their match history.

**Auth**: Admin required

**URL Params**: `tournamentId` (number)

**Response** `200`:
```json
[
  {
    "name": "Player1",
    "matches": [
      {
        "id": 1,
        "round": 1,
        "match": 1,
        "player1": "Player1",
        "player2": "Player2",
        "player1_hits": 5,
        "player2_hits": 3,
        "winner": "Player1"
      }
    ]
  }
]
```

**Errors**: `400` malformed tournament id, `403` unauthorized

---

### POST `/api/tournament/[tournamentId]/players/bulk`

Add several players to a tournament at once, creating any that don't exist yet.

**Auth**: Admin required

**Request Body**:
```json
{
  "names": ["Alice", "Bob"]
}
```

Names are trimmed; blank and duplicate names are dropped.

**Response** `200`: `{ "added": ["Alice"], "errors": ["Bob"] }` (`errors` lists names that couldn't be added)

**Errors**: `400` malformed tournament id or a body that isn't `{ names: string[] }`, `401` no session, `403` not admin, `404` tournament not found, `500` the tournament lookup failed

---

### GET `/api/admin/players`

List all players in the system (global player registry).

**Auth**: Admin required

**Response** `200`:
```json
[
  { "player_name": "Player1" },
  { "player_name": "Player2" }
]
```

---

### POST `/api/admin/players`

Create a standalone player (not added to any tournament).

**Auth**: Admin required

**Request Body**:
```json
{
  "playerName": "NewPlayer"
}
```

**Validation**: Non-empty, max 16 characters

**Response** `201`: Player object

**Errors**: `400` validation error, `401` unauthorized

---

### PATCH `/api/admin/players/[name]`

Rename a player.

**Auth**: Admin required

**URL Params**: `name` (current player name)

**Request Body**:
```json
{
  "newName": "UpdatedName"
}
```

**Response** `200`: Updated player object

---

## Tournament Endpoints

### POST `/api/tournament/name`

Create or update a tournament.

**Auth**: Admin required

**Request Body**:
```json
{
  "id": 5,
  "name": "Spring Championship 2025",
  "require_submitter_identity": false,
  "public_results": true
}
```

**Response** `200`: Success message

**Errors**: `400` parsing error, `403` unauthorized

---

### DELETE `/api/tournament/name`

Delete a tournament.

**Auth**: Admin required

**Request Body**:
```json
{
  "id": 5,
  "name": "Spring Championship 2025"
}
```

**Response** `200`: Confirmation message

---

### POST `/api/tournament/[tournamentId]/seed-from-pools/[poolsRoundId]`

Seed the bracket of an elimination round from the results of a pools round in the same tournament.

**Auth**: Admin required (`403` otherwise)

**URL Params**:
- `tournamentId`: Tournament to seed
- `poolsRoundId`: A `pools` round of that tournament

**Logic**:
1. Checks that `poolsRoundId` belongs to the tournament, is a `pools` round, and is the last pools round before an elimination round (the round right after it is `elimination`)
2. Refuses if the tournament is already seeded (a fencer has a `bracket_seed`)
3. Refuses until every fencer who hasn't withdrawn has fenced everyone in their pool in that round (fencers with no pool count as one group). A fencer who can't finish is marked withdrawn, which eliminates them. A fencer alone in their group has no bouts in the round and is eliminated too
4. Annuls all bouts of withdrawn fencers and leaves those fencers out, then ranks the remaining players across pools on that round's bouts only: win percentage, then hit index, then hits scored (all highest first); fencers still tied are ordered at random
5. Calculates bracket positions with proper bye handling
6. In one transaction, after locking the tournament's rows: checks again that it isn't seeded, clears `bracket_match` and `bracket_seed` for every fencer in the tournament, then writes them for the seeded fencers (no inserts)

**Errors**:
- `400`: malformed tournament or round id, round not found or not a pools round, not directly followed by an elimination round, fewer than 2 fencers to seed, or a database failure
- `409` `Tournament already seeded` (plain text), also when another request seeded it first
- `409` with a JSON body when pool bouts are still to be fenced:
  ```json
  { "error": "Pool bouts not fenced yet", "unfenced": [["Alice", "Bob"]] }
  ```

**Response** `200`: The tournament's full player list with updated bracket fields

---

## Match Endpoints

### POST `/api/matches`

Create a new match.

**Auth**: Admin required

**Request Body**:
```json
{
  "player1": "Alice",
  "player2": "Bob",
  "player1_hits": 5,
  "player2_hits": 3,
  "winner": "Alice",
  "tournament_id": 5,
  "round": 1,
  "match": 1,
  "submitted_by_token": null,
  "submitted_at": null
}
```

**Validation**: `winner` must not be null.

**Response** `200`: Created match row

**Errors**: `400` invalid body or `tournament_id`, null winner, or the match could not be saved (`The match could not be saved`), `403` unauthorized, `409` duplicate match (unique constraint; `These fencers already have a match in this round`) or a fencer has withdrawn (`Withdrawn: <names>`), `500` the withdrawal check failed

---

### PUT `/api/matches`

Update an existing match.

**Auth**: Admin required

**Request Body**: Same as POST

**Response** `200`: Updated match row

**Errors**: `400` invalid body or `tournament_id`, null winner, no such match (`The match was not found`) or the match could not be saved (`The match could not be saved`), `403` unauthorized

---

### DELETE `/api/matches`

Delete a match.

**Auth**: Admin required

**Request Body**: Match object (minimal, with identifying fields)

**Response** `200`: Deleted match data

**Errors**: `400` invalid body or `tournament_id`, or the match could not be deleted, `403` unauthorized

---

## Pool Endpoints

### GET `/api/tournament/[tournamentId]/pools`

Get all pools for a tournament.

**Auth**: Optional for tournaments with public results; otherwise requires a logged-in user.

**Errors**: `400` malformed tournament id · `403` no access (anonymous callers get this whether the tournament is private, missing, or the lookup failed) · `404` a logged-in user asked for a missing tournament · `500` the tournament lookup or the data query failed (logged-in users, or anyone for a public tournament)

**Response** `200`:
```json
[
  { "id": 1, "tournament_id": 5, "name": "Pool 1" },
  { "id": 2, "tournament_id": 5, "name": "Pool 2" }
]
```

---

### POST `/api/tournament/[tournamentId]/pools`

Create a new pool.

**Auth**: Admin required

**Request Body**:
```json
{
  "name": "Pool 3"
}
```

`name` is optional — auto-generated as "Pool N" if omitted.

**Response** `200`: Created pool object

**Errors**: `400` malformed tournament id, `401` no session, `403` not admin, `500` the pool could not be created

---

### DELETE `/api/tournament/[tournamentId]/pools`

Delete a pool.

**Auth**: Admin required

**Request Body**:
```json
{
  "poolId": 2
}
```

**Response** `200`: "OK"

**Errors**: `400` malformed tournament id or missing `poolId`, `401` no session, `403` not admin, `404` pool not found, `500` database error

---

### POST `/api/tournament/[tournamentId]/pools/[poolId]/players`

Assign a player to a pool. Use `poolId=0` to unassign.

**Auth**: Admin required

**Request Body**:
```json
{
  "playerName": "Alice"
}
```

**Response** `200`: "OK"

**Errors**: `400` malformed tournament or pool id (`0` is allowed) or missing `playerName`, `401` no session, `403` not admin, `404` pool not found (unless poolId=0), `500` database error

---

## Round Endpoints

### GET `/api/tournament/[tournamentId]/rounds`

Get all rounds for a tournament, ordered by `round_order`.

**Auth**: Optional for tournaments with public results; otherwise requires a logged-in user.

**Errors**: `400` malformed tournament id · `403` no access (anonymous callers get this whether the tournament is private, missing, or the lookup failed) · `404` a logged-in user asked for a missing tournament · `500` the tournament lookup or the data query failed (logged-in users, or anyone for a public tournament)

**Response** `200`:
```json
[
  { "id": 1, "tournament_id": 5, "round_order": 1, "type": "pools" },
  { "id": 2, "tournament_id": 5, "round_order": 2, "type": "pools" }
]
```

---

### POST `/api/tournament/[tournamentId]/rounds`

Create a new round.

**Auth**: Admin required

**Request Body**:
```json
{
  "type": "pools"
}
```

`type` must be `"pools"` or `"elimination"`. The round is added after the tournament's last round.

**Response** `200`: Created round object

**Errors**: `400` malformed tournament id, bad JSON, or missing or invalid `type`, `401` no session, `403` not admin, `500` the round could not be created

---

### DELETE `/api/tournament/[tournamentId]/rounds`

Delete a round.

**Auth**: Admin required

**Request Body**:
```json
{
  "roundId": 2
}
```

**Response** `200`: "OK"

**Errors**: `400` malformed tournament id, bad JSON, or missing or invalid `roundId`, `401` no session, `403` not admin, `404` round not found, `500` database error

---

## QR Match Endpoints

### POST `/api/qr-match/generate`

Generate QR code data for external match submission.

**Auth**: Admin required

**Request Body**:
```json
{
  "player1": "Alice",
  "player2": "Bob",
  "tournamentId": 5,
  "round": 1,
  "match": 1
}
```

**Response** `200`:
```json
{
  "matchId": "abc123def456",
  "player1": "Alice",
  "player2": "Bob",
  "tournamentId": 5,
  "round": 1,
  "baseUri": "https://myapp.vercel.app",
  "submitUrl": "https://myapp.vercel.app/api/qr-match/submit",
  "requireSubmitterIdentity": false
}
```

The generated `matchId` is stored in memory and expires after 1 hour.

**Errors**: `400` invalid body or `tournamentId`, `403` unauthorized, `404` tournament not found, `409` a fencer has withdrawn (`Withdrawn: <names>`), `500` withdrawal check or storage failed

---

### POST `/api/qr-match/submit`

Submit match results from an external QR code scanner.

**Auth**: Device token required only if tournament has `require_submitter_identity` enabled.

**CORS**: Enabled (see OPTIONS endpoint)

**Request Body**:
```json
{
  "matchId": "abc123def456",
  "deviceToken": "device-token-here",
  "player1_hits": 5,
  "player2_hits": 3,
  "winner": "Alice"
}
```

**Validation** (Zod schema):
- `player1_hits`: Non-negative integer
- `player2_hits`: Non-negative integer
- `winner`: Must match either player1 or player2 name from stored match data

**Response** `200`:
```json
{
  "success": true,
  "match": {
    "id": 42,
    "tournament_id": 5,
    "round": 1,
    "match": 1,
    "player1": "Alice",
    "player2": "Bob",
    "player1_hits": 5,
    "player2_hits": 3,
    "winner": "Alice"
  }
}
```

**Errors**: `400` validation error or the match could not be saved (`The match could not be saved`), `401` invalid/missing device token, `404` matchId not found/expired, `409` a fencer withdrew after the code was generated (`Withdrawn: <names>`) or the bout was already recorded (`These fencers already have a match in this round`), `500` database error

---

### OPTIONS `/api/qr-match/submit`

CORS preflight handler.

**Response** `200` with headers:
```
Access-Control-Allow-Origin: * (dev) or CORS_ALLOWED_ORIGIN (prod)
Access-Control-Allow-Methods: POST, OPTIONS
Access-Control-Allow-Headers: Content-Type, Authorization
Access-Control-Max-Age: 86400
```

---

## Device Registration Endpoints

### POST `/api/submitter/register`

Register a new external device for QR match submissions.

**Auth**: None (public endpoint)

**CORS**: Enabled

**Request Body**:
```json
{
  "name": "Referee Tablet 1"
}
```

**Response** `201`:
```json
{
  "deviceToken": "generated-unique-token",
  "name": "Referee Tablet 1",
  "message": "Device registered successfully"
}
```

---

### OPTIONS `/api/submitter/register`

CORS preflight handler. Same headers as QR match submit.

---

## Admin User Endpoints

### GET `/api/admin/users`

List all users.

**Auth**: Admin required

**Response** `200`:
```json
[
  { "username": "admin1", "role": "admin" },
  { "username": "referee1", "role": "user" }
]
```

Passwords are excluded from the response.

---

### POST `/api/admin/users`

Create a new user.

**Auth**: Admin required

**Request Body**:
```json
{
  "username": "newuser",
  "password": "securepassword",
  "role": "user"
}
```

`role` must be `"user"` or `"admin"`.

**Response** `201`: Created user object

---

### GET `/api/admin/users/[username]`

Get a specific user.

**Auth**: Admin required

**Response** `200`: User object (without password)

**Errors**: `404` user not found

---

### PATCH `/api/admin/users/[username]`

Update a user's role or password (one at a time).

**Auth**: Admin required

**Request Body** (one of):
```json
{ "role": "admin" }
```
or
```json
{ "password": "newpassword" }
```

Cannot update both in the same request.

**Response** `200`: Updated user data or success message

---

### DELETE `/api/admin/users/[username]`

Delete a user.

**Auth**: Admin required

**Protection**: Cannot delete the last admin user.

**Response** `200`: Success message

**Errors**: `400` attempting to delete last admin

---

## Admin Device Endpoints

### GET `/api/admin/devices`

List all registered devices.

**Auth**: Admin required

**Response** `200`:
```json
[
  {
    "device_token": "abc-123",
    "submitter_name": "Referee Tablet 1",
    "created_at": "2025-01-15T10:30:00Z",
    "last_used": "2025-01-20T14:22:00Z"
  }
]
```

---

### DELETE `/api/admin/devices/[deviceToken]`

Revoke a device token.

**Auth**: Admin required

**Response** `200`: Success message

---

## Admin QR Audit Endpoint

### GET `/api/admin/qr-audit`

Retrieve QR code submission audit logs.

**Auth**: Admin required

**Response** `200`: Array of audit log entries

Each entry is a match submitted through the QR flow (`submitted_by_token` set), newest first: tournament, round, match number, players, hits, winner, submitter name and submission time.

---

## Error Response Format

All error responses follow a consistent format:

```json
{
  "error": "Description of what went wrong"
}
```

### Standard HTTP Status Codes

| Code | Usage |
|------|-------|
| `200` | Successful GET, PUT, DELETE |
| `201` | Successful POST (resource created) |
| `400` | Invalid input, validation failure, bad JSON |
| `401` | Missing or invalid authentication |
| `403` | Insufficient permissions (not admin) |
| `404` | Resource not found |
| `409` | Conflict (duplicate unique constraint) |
| `500` | Server/database error |
