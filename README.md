# NoteBot Backend Server

Production-ready Node.js/Express backend with PostgreSQL, JWT authentication, and WebSocket support.

## Features

- ✅ User authentication (register/login with JWT)
- ✅ RESTful API for all CRUD operations
- ✅ Real-time updates via WebSockets
- ✅ PostgreSQL database with proper indexing
- ✅ Project sharing and collaboration
- ✅ Comments system
- ✅ Analytics endpoints
- ✅ Security best practices (bcrypt, JWT, CORS)

## Prerequisites

- Node.js >= 18.0.0
- PostgreSQL >= 13
- npm or yarn

## Quick Start

### 1. Install Dependencies

```bash
npm install
```

### 2. Setup Database

Create a PostgreSQL database:

```bash
createdb notebot
```

Run the schema:

```bash
psql notebot < schema.sql
```

Or manually:

```bash
psql -U your_username -d notebot -f schema.sql
```

### 3. Environment Variables

Copy `.env.example` to `.env` and update values:

```bash
cp .env.example .env
```

Edit `.env`:

```env
DATABASE_URL=postgresql://your_username:your_password@localhost:5432/notebot
JWT_SECRET=your-random-secret-key-here
PORT=5000
NODE_ENV=development
FRONTEND_URL=http://localhost:3000
```

### 4. Start Server

Development mode (with auto-reload):

```bash
npm run dev
```

Production mode:

```bash
npm start
```

Server will run on `http://localhost:5000`

## API Endpoints

### Authentication

- `POST /api/auth/register` - Register new user
- `POST /api/auth/login` - Login user
- `GET /api/auth/me` - Get current user (requires auth)

### Projects

- `GET /api/projects` - Get all user projects
- `POST /api/projects` - Create new project
- `PUT /api/projects/:id` - Update project
- `DELETE /api/projects/:id` - Delete project
- `POST /api/projects/:id/share` - Share project with user
- `GET /api/projects/:id/members` - Get project members

### Notes

- `GET /api/notes` - Get all notes
- `POST /api/notes` - Create new note
- `PUT /api/notes/:id` - Update note
- `DELETE /api/notes/:id` - Delete note

### Comments

- `GET /api/notes/:noteId/comments` - Get note comments
- `POST /api/notes/:noteId/comments` - Add comment
- `DELETE /api/comments/:id` - Delete comment

### Analytics

- `GET /api/analytics` - Get user analytics

### Health Check

- `GET /health` - Server health status

## API Usage Examples

### Register User

```bash
curl -X POST http://localhost:5000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "name": "John Doe",
    "email": "john@example.com",
    "password": "securepassword123"
  }'
```

Response:

```json
{
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": {
    "id": 1,
    "name": "John Doe",
    "email": "john@example.com",
    "initials": "JO"
  }
}
```

### Create Note (with auth token)

```bash
curl -X POST http://localhost:5000/api/notes \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -d '{
    "text": "Need to finalize Vacancy 11 Houses concept",
    "project_id": 1,
    "type": "task",
    "priority": "high",
    "tags": ["vacancy", "urgent"]
  }'
```

## WebSocket Events

Connect to WebSocket server:

```javascript
const socket = io('http://localhost:5000');

// Listen for events
socket.on('note_created', (note) => {
  console.log('New note:', note);
});

socket.on('project_shared', (data) => {
  console.log('Project shared:', data);
});

// Join project room
socket.emit('join_project', projectId);
```

Available events:

- `note_created` - New note added
- `note_updated` - Note updated
- `note_deleted` - Note deleted
- `comment_added` - Comment added
- `project_created` - Project created
- `project_updated` - Project updated
- `project_deleted` - Project deleted
- `project_shared` - Project shared with user

## Database Schema

```
users
├── id (PK)
├── name
├── email (unique)
├── password (hashed)
├── initials
└── timestamps

projects
├── id (PK)
├── name
├── description
├── color
├── status
├── shared
├── owner_id (FK -> users)
└── timestamps

project_members
├── id (PK)
├── project_id (FK -> projects)
├── user_id (FK -> users)
├── role
└── joined_at

notes
├── id (PK)
├── text
├── project_id (FK -> projects)
├── type
├── priority
├── due_date
├── completed
├── tags (JSONB)
├── suggested_actions (JSONB)
├── created_by (FK -> users)
└── timestamps

comments
├── id (PK)
├── note_id (FK -> notes)
├── user_id (FK -> users)
├── text
└── timestamps
```

## Deployment

### Deploy to Railway

1. Install Railway CLI:

```bash
npm install -g @railway/cli
```

2. Login:

```bash
railway login
```

3. Initialize project:

```bash
railway init
```

4. Add PostgreSQL:

```bash
railway add postgres
```

5. Set environment variables in Railway dashboard

6. Deploy:

```bash
railway up
```

### Deploy to Render

1. Create account at render.com
2. Create new Web Service
3. Connect your GitHub repo
4. Add PostgreSQL database
5. Set environment variables
6. Deploy

### Deploy to Heroku

1. Install Heroku CLI
2. Login:

```bash
heroku login
```

3. Create app:

```bash
heroku create notebot-api
```

4. Add PostgreSQL:

```bash
heroku addons:create heroku-postgresql:mini
```

5. Set config:

```bash
heroku config:set JWT_SECRET=your-secret
heroku config:set NODE_ENV=production
```

6. Deploy:

```bash
git push heroku main
```

7. Run migrations:

```bash
heroku pg:psql < schema.sql
```

## Security Considerations

- ✅ Passwords hashed with bcrypt (10 rounds)
- ✅ JWT tokens with 7-day expiration
- ✅ CORS enabled for specified origins only
- ✅ SQL injection prevention via parameterized queries
- ✅ Input validation on all endpoints
- ⚠️ Add rate limiting in production (commented in code)
- ⚠️ Add helmet middleware for security headers
- ⚠️ Use HTTPS in production
- ⚠️ Implement refresh tokens for better security
- ⚠️ Add request logging (Morgan)

## Performance Optimization

- ✅ Database indexes on frequently queried columns
- ✅ Connection pooling with pg
- ⚠️ Add Redis for caching (optional)
- ⚠️ Add database query optimization
- ⚠️ Add CDN for static assets
- ⚠️ Implement pagination for large datasets

## Monitoring

Recommended monitoring tools:

- **Sentry** - Error tracking
- **DataDog** - Performance monitoring
- **LogRocket** - Session replay
- **Papertrail** - Log management

## Testing

```bash
npm test
```

(Note: Tests not yet implemented - add Jest tests in `__tests__` folder)

## Support

For issues, questions, or contributions, please open an issue on GitHub.

## License

MIT
