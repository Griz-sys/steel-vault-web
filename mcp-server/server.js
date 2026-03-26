import express from 'express';
import cors from 'cors';
import { queryDatabase } from './db.js';
import { validateQuery } from './validators.js';

const app = express();
app.use(cors());
app.use(express.json());

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'hrms-mcp-server' });
});

// Execute SQL query endpoint
app.post('/execute', async (req, res) => {
  try {
    const { query } = req.body;

    if (!query) {
      return res.status(400).json({ error: 'Query parameter required' });
    }

    // Validate query
    const validated = validateQuery(query);

    // Execute query
    const results = await queryDatabase(validated);

    res.json({
      success: true,
      data: results,
      rowCount: results.length,
    });
  } catch (error) {
    console.error('Query error:', error.message);
    res.status(400).json({
      success: false,
      error: error.message,
    });
  }
});

// Get database schema (for Claude to understand)
app.get('/schema', async (req, res) => {
  try {
    const query = `
      SELECT table_name, column_name, data_type 
      FROM information_schema.columns 
      WHERE table_schema = 'public' 
      ORDER BY table_name, ordinal_position
    `;
    const results = await queryDatabase(query);
    res.json({ success: true, schema: results });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`MCP Server listening on port ${PORT}`);
  console.log(`Health check: http://localhost:${PORT}/health`);
  console.log(`Execute query: POST http://localhost:${PORT}/execute`);
  console.log(`Get schema: GET http://localhost:${PORT}/schema`);
});
