export function validateQuery(query) {
  const trimmed = query.trim().toUpperCase();
  
  // Only SELECT allowed
  if (!trimmed.startsWith('SELECT')) {
    throw new Error('Only SELECT queries are allowed');
  }

  // Dangerous keywords
  const forbiddenKeywords = ['DROP', 'DELETE', 'UPDATE', 'INSERT', 'ALTER', 'TRUNCATE'];
  for (const keyword of forbiddenKeywords) {
    if (trimmed.includes(keyword)) {
      throw new Error(`${keyword} operations not permitted`);
    }
  }

  // No multi-statement queries
  if (query.includes(';') && !query.trim().endsWith(';')) {
    throw new Error('Multi-statement queries not allowed');
  }

  // Add LIMIT if missing
  if (!trimmed.includes('LIMIT')) {
    query += ' LIMIT 50';
  }

  return query;
}
