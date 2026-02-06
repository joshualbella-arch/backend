const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');
const http = require('http');
const { Server } = require('socket.io');
require('dotenv').config();

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: process.env.FRONTEND_URL || 'http://localhost:3000',
    methods: ['GET', 'POST', 'PUT', 'DELETE']
  }
});

// Middleware
app.use(cors());
app.use(express.json());

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgresql://localhost/notebot',
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
});

// Test database connection
pool.connect((err, client, release) => {
  if (err) {
    console.error('Error connecting to database:', err.stack);
  } else {
    console.log('✅ Database connected successfully');
    release();
  }
});

// JWT secret
const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-in-production';

// Middleware to verify JWT token
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Access token required' });
  }

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) {
      return res.status(403).json({ error: 'Invalid or expired token' });
    }
    req.user = user;
    next();
  });
};

// ==================== AUTH ROUTES ====================

// Register new user
app.post('/api/auth/register', async (req, res) => {
  try {
    const { name, email, password } = req.body;

    // Validate input
    if (!name || !email || !password) {
      return res.status(400).json({ error: 'All fields are required' });
    }

    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    // Check if user already exists
    const existingUser = await pool.query(
      'SELECT * FROM users WHERE email = $1',
      [email]
    );

    if (existingUser.rows.length > 0) {
      return res.status(400).json({ error: 'Email already registered' });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create user
    const result = await pool.query(
      'INSERT INTO users (name, email, password, initials) VALUES ($1, $2, $3, $4) RETURNING id, name, email, initials, created_at',
      [name, email, hashedPassword, name.substring(0, 2).toUpperCase()]
    );

    const user = result.rows[0];

    // Generate JWT token
    const token = jwt.sign(
      { id: user.id, email: user.email },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.status(201).json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        initials: user.initials
      }
    });
  } catch (error) {
    console.error('Register error:', error);
    res.status(500).json({ error: 'Server error during registration' });
  }
});

// Login
app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password required' });
    }

    // Find user
    const result = await pool.query(
      'SELECT * FROM users WHERE email = $1',
      [email]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const user = result.rows[0];

    // Check password
    const validPassword = await bcrypt.compare(password, user.password);
    if (!validPassword) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Generate JWT token
    const token = jwt.sign(
      { id: user.id, email: user.email },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        initials: user.initials
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Server error during login' });
  }
});

// Get current user
app.get('/api/auth/me', authenticateToken, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, name, email, initials, created_at FROM users WHERE id = $1',
      [req.user.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error('Get user error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// ==================== PROJECT ROUTES ====================

// Get all projects for user
app.get('/api/projects', authenticateToken, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT p.*, 
        (SELECT COUNT(*) FROM notes WHERE project_id = p.id) as note_count,
        (SELECT COUNT(*) FROM notes WHERE project_id = p.id AND completed = true) as completed_count
       FROM projects p
       LEFT JOIN project_members pm ON p.id = pm.project_id
       WHERE p.owner_id = $1 OR pm.user_id = $1
       GROUP BY p.id
       ORDER BY p.created_at DESC`,
      [req.user.id]
    );

    res.json(result.rows);
  } catch (error) {
    console.error('Get projects error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Create new project
app.post('/api/projects', authenticateToken, async (req, res) => {
  try {
    const { name, description, color, status } = req.body;

    if (!name) {
      return res.status(400).json({ error: 'Project name required' });
    }

    const result = await pool.query(
      'INSERT INTO projects (name, description, color, status, owner_id) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [name, description || '', color || '#00d9ff', status || 'on-track', req.user.id]
    );

    // Emit to all connected clients
    io.emit('project_created', result.rows[0]);

    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('Create project error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Update project
app.put('/api/projects/:id', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, description, color, status } = req.body;

    // Check if user owns project
    const projectCheck = await pool.query(
      'SELECT * FROM projects WHERE id = $1 AND owner_id = $2',
      [id, req.user.id]
    );

    if (projectCheck.rows.length === 0) {
      return res.status(403).json({ error: 'Not authorized to update this project' });
    }

    const result = await pool.query(
      'UPDATE projects SET name = $1, description = $2, color = $3, status = $4, updated_at = NOW() WHERE id = $5 RETURNING *',
      [name, description, color, status, id]
    );

    io.emit('project_updated', result.rows[0]);

    res.json(result.rows[0]);
  } catch (error) {
    console.error('Update project error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Delete project
app.delete('/api/projects/:id', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;

    const projectCheck = await pool.query(
      'SELECT * FROM projects WHERE id = $1 AND owner_id = $2',
      [id, req.user.id]
    );

    if (projectCheck.rows.length === 0) {
      return res.status(403).json({ error: 'Not authorized to delete this project' });
    }

    await pool.query('DELETE FROM projects WHERE id = $1', [id]);

    io.emit('project_deleted', { id });

    res.json({ message: 'Project deleted' });
  } catch (error) {
    console.error('Delete project error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Share project with user
app.post('/api/projects/:id/share', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { email, role } = req.body;

    // Check if user owns project
    const projectCheck = await pool.query(
      'SELECT * FROM projects WHERE id = $1 AND owner_id = $2',
      [id, req.user.id]
    );

    if (projectCheck.rows.length === 0) {
      return res.status(403).json({ error: 'Not authorized to share this project' });
    }

    // Find user to share with
    const userResult = await pool.query(
      'SELECT id, name, email, initials FROM users WHERE email = $1',
      [email]
    );

    if (userResult.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    const sharedUser = userResult.rows[0];

    // Check if already shared
    const existingShare = await pool.query(
      'SELECT * FROM project_members WHERE project_id = $1 AND user_id = $2',
      [id, sharedUser.id]
    );

    if (existingShare.rows.length > 0) {
      return res.status(400).json({ error: 'Project already shared with this user' });
    }

    // Add project member
    await pool.query(
      'INSERT INTO project_members (project_id, user_id, role) VALUES ($1, $2, $3)',
      [id, sharedUser.id, role || 'collaborator']
    );

    // Update project to mark as shared
    await pool.query(
      'UPDATE projects SET shared = true WHERE id = $1',
      [id]
    );

    io.emit('project_shared', { projectId: id, user: sharedUser });

    res.json({ message: 'Project shared successfully', user: sharedUser });
  } catch (error) {
    console.error('Share project error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get project members
app.get('/api/projects/:id/members', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;

    const result = await pool.query(
      `SELECT u.id, u.name, u.email, u.initials, pm.role, pm.joined_at
       FROM project_members pm
       JOIN users u ON pm.user_id = u.id
       WHERE pm.project_id = $1`,
      [id]
    );

    res.json(result.rows);
  } catch (error) {
    console.error('Get project members error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// ==================== NOTE ROUTES ====================

// Get all notes for user's projects
app.get('/api/notes', authenticateToken, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT n.*, p.name as project_name, u.name as created_by_name
       FROM notes n
       JOIN projects p ON n.project_id = p.id
       JOIN users u ON n.created_by = u.id
       LEFT JOIN project_members pm ON p.id = pm.project_id
       WHERE p.owner_id = $1 OR pm.user_id = $1
       ORDER BY n.created_at DESC`,
      [req.user.id]
    );

    res.json(result.rows);
  } catch (error) {
    console.error('Get notes error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Create new note
app.post('/api/notes', authenticateToken, async (req, res) => {
  try {
    const {
      text,
      project_id,
      type,
      priority,
      due_date,
      tags,
      suggested_actions
    } = req.body;

    if (!text || !project_id) {
      return res.status(400).json({ error: 'Text and project_id required' });
    }

    const result = await pool.query(
      `INSERT INTO notes 
       (text, project_id, type, priority, due_date, tags, suggested_actions, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        text,
        project_id,
        type || 'idea',
        priority || 'medium',
        due_date,
        JSON.stringify(tags || []),
        JSON.stringify(suggested_actions || []),
        req.user.id
      ]
    );

    const note = result.rows[0];

    // Get project name
    const projectResult = await pool.query(
      'SELECT name FROM projects WHERE id = $1',
      [project_id]
    );
    note.project_name = projectResult.rows[0]?.name;

    io.emit('note_created', note);

    res.status(201).json(note);
  } catch (error) {
    console.error('Create note error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Update note
app.put('/api/notes/:id', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { text, type, priority, due_date, completed, tags } = req.body;

    const result = await pool.query(
      `UPDATE notes 
       SET text = COALESCE($1, text),
           type = COALESCE($2, type),
           priority = COALESCE($3, priority),
           due_date = COALESCE($4, due_date),
           completed = COALESCE($5, completed),
           tags = COALESCE($6, tags),
           updated_at = NOW()
       WHERE id = $7
       RETURNING *`,
      [text, type, priority, due_date, completed, JSON.stringify(tags), id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Note not found' });
    }

    io.emit('note_updated', result.rows[0]);

    res.json(result.rows[0]);
  } catch (error) {
    console.error('Update note error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Delete note
app.delete('/api/notes/:id', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;

    await pool.query('DELETE FROM notes WHERE id = $1', [id]);

    io.emit('note_deleted', { id });

    res.json({ message: 'Note deleted' });
  } catch (error) {
    console.error('Delete note error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// ==================== COMMENT ROUTES ====================

// Get comments for a note
app.get('/api/notes/:noteId/comments', authenticateToken, async (req, res) => {
  try {
    const { noteId } = req.params;

    const result = await pool.query(
      `SELECT c.*, u.name as author_name, u.initials as author_initials
       FROM comments c
       JOIN users u ON c.user_id = u.id
       WHERE c.note_id = $1
       ORDER BY c.created_at ASC`,
      [noteId]
    );

    res.json(result.rows);
  } catch (error) {
    console.error('Get comments error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Add comment to note
app.post('/api/notes/:noteId/comments', authenticateToken, async (req, res) => {
  try {
    const { noteId } = req.params;
    const { text } = req.body;

    if (!text) {
      return res.status(400).json({ error: 'Comment text required' });
    }

    const result = await pool.query(
      `INSERT INTO comments (note_id, user_id, text)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [noteId, req.user.id, text]
    );

    const comment = result.rows[0];

    // Get user info
    const userResult = await pool.query(
      'SELECT name, initials FROM users WHERE id = $1',
      [req.user.id]
    );
    comment.author_name = userResult.rows[0].name;
    comment.author_initials = userResult.rows[0].initials;

    io.emit('comment_added', comment);

    res.status(201).json(comment);
  } catch (error) {
    console.error('Add comment error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Delete comment
app.delete('/api/comments/:id', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;

    // Check if user owns comment
    const commentCheck = await pool.query(
      'SELECT * FROM comments WHERE id = $1 AND user_id = $2',
      [id, req.user.id]
    );

    if (commentCheck.rows.length === 0) {
      return res.status(403).json({ error: 'Not authorized to delete this comment' });
    }

    await pool.query('DELETE FROM comments WHERE id = $1', [id]);

    io.emit('comment_deleted', { id });

    res.json({ message: 'Comment deleted' });
  } catch (error) {
    console.error('Delete comment error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// ==================== ANALYTICS ROUTES ====================

// Get user analytics
app.get('/api/analytics', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;

    // Total notes
    const totalNotes = await pool.query(
      `SELECT COUNT(*) as count FROM notes n
       JOIN projects p ON n.project_id = p.id
       WHERE p.owner_id = $1`,
      [userId]
    );

    // Completed notes
    const completedNotes = await pool.query(
      `SELECT COUNT(*) as count FROM notes n
       JOIN projects p ON n.project_id = p.id
       WHERE p.owner_id = $1 AND n.completed = true`,
      [userId]
    );

    // Notes by type
    const notesByType = await pool.query(
      `SELECT n.type, COUNT(*) as count FROM notes n
       JOIN projects p ON n.project_id = p.id
       WHERE p.owner_id = $1
       GROUP BY n.type`,
      [userId]
    );

    // Notes by priority
    const notesByPriority = await pool.query(
      `SELECT n.priority, COUNT(*) as count FROM notes n
       JOIN projects p ON n.project_id = p.id
       WHERE p.owner_id = $1
       GROUP BY n.priority`,
      [userId]
    );

    // Last 7 days activity
    const last7Days = await pool.query(
      `SELECT DATE(n.created_at) as date, COUNT(*) as count
       FROM notes n
       JOIN projects p ON n.project_id = p.id
       WHERE p.owner_id = $1 AND n.created_at >= NOW() - INTERVAL '7 days'
       GROUP BY DATE(n.created_at)
       ORDER BY date ASC`,
      [userId]
    );

    res.json({
      totalNotes: parseInt(totalNotes.rows[0].count),
      completedNotes: parseInt(completedNotes.rows[0].count),
      notesByType: notesByType.rows,
      notesByPriority: notesByPriority.rows,
      last7Days: last7Days.rows
    });
  } catch (error) {
    console.error('Get analytics error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// ==================== WEBSOCKET ====================

io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);

  socket.on('join_project', (projectId) => {
    socket.join(`project_${projectId}`);
    console.log(`Socket ${socket.id} joined project ${projectId}`);
  });

  socket.on('leave_project', (projectId) => {
    socket.leave(`project_${projectId}`);
  });

  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id);
  });
});

// ==================== HEALTH CHECK ====================

app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ==================== START SERVER ====================

const PORT = process.env.PORT || 5000;

server.listen(PORT, () => {
  console.log(`
╔═══════════════════════════════════════╗
║   🤖 NoteBot API Server Running       ║
║   Port: ${PORT}                        ║
║   Environment: ${process.env.NODE_ENV || 'development'}      ║
╚═══════════════════════════════════════╝
  `);
});

module.exports = { app, server, io };
