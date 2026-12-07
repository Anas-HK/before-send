// Indexes and constraints. Applied once, when a store is seeded.
export const SCHEMA: readonly string[] = [
  "CREATE CONSTRAINT message_id IF NOT EXISTS FOR (n:Message) REQUIRE n.id IS UNIQUE",
  "CREATE CONSTRAINT party_id IF NOT EXISTS FOR (n:Party) REQUIRE n.id IS UNIQUE",
  "CREATE CONSTRAINT deliverable_id IF NOT EXISTS FOR (n:Deliverable) REQUIRE n.id IS UNIQUE",
  "CREATE CONSTRAINT alias_id IF NOT EXISTS FOR (n:Alias) REQUIRE n.id IS UNIQUE",
  "CREATE CONSTRAINT commitment_id IF NOT EXISTS FOR (n:Commitment) REQUIRE n.id IS UNIQUE",
  "CREATE CONSTRAINT quote_id IF NOT EXISTS FOR (n:Quote) REQUIRE n.id IS UNIQUE",
  "CREATE CONSTRAINT quote_line_id IF NOT EXISTS FOR (n:QuoteLine) REQUIRE n.id IS UNIQUE",
  "CREATE FULLTEXT INDEX alias_text IF NOT EXISTS FOR (a:Alias) ON EACH [a.text]",
  "CREATE FULLTEXT INDEX message_text IF NOT EXISTS FOR (m:Message) ON EACH [m.text]",
];
