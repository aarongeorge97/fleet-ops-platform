-- =============================================
-- Migration 012: AI Agent Infrastructure
-- Supports AI-powered operations, embeddings, and automation
-- =============================================

-- 1. AI Agent Conversations (for Claude-powered ops assistant)
CREATE TABLE ai_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  title TEXT,
  context JSONB DEFAULT '{}',       -- User context, active filters, current view
  status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'archived', 'escalated')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE ai_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  role VARCHAR(20) NOT NULL CHECK (role IN ('user', 'assistant', 'system', 'tool')),
  content TEXT NOT NULL,
  tool_calls JSONB,                 -- Function calling metadata
  tool_results JSONB,               -- Results from tool execution
  tokens_used INT,
  model VARCHAR(50) DEFAULT 'claude-sonnet-4-20250514',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_ai_messages_conv ON ai_messages(conversation_id);
CREATE INDEX idx_ai_messages_created ON ai_messages(created_at);

-- 2. Scheduled Reports (automated daily/weekly reports)
CREATE TABLE scheduled_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  report_type VARCHAR(30) NOT NULL CHECK (report_type IN (
    'daily_ops', 'weekly_summary', 'driver_performance',
    'vendor_financials', 'oos_analysis', 'route_efficiency',
    'customer_health', 'custom'
  )),
  schedule_cron TEXT NOT NULL,       -- Cron expression (e.g., '0 6 * * *' for 6am daily)
  recipients JSONB NOT NULL DEFAULT '[]',  -- [{email, name}]
  parameters JSONB DEFAULT '{}',     -- Report parameters (date range, filters)
  template TEXT,                     -- Custom report template
  last_run TIMESTAMPTZ,
  next_run TIMESTAMPTZ,
  is_active BOOLEAN DEFAULT TRUE,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Automation Rules (event-driven automation)
CREATE TABLE automation_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT,
  trigger_event VARCHAR(50) NOT NULL,  -- Event type that triggers this rule
  conditions JSONB NOT NULL DEFAULT '{}',  -- Conditions to evaluate
  actions JSONB NOT NULL DEFAULT '[]',     -- Actions to execute
  -- e.g., {"type": "send_notification", "channel": "slack", "message": "..."}
  -- e.g., {"type": "create_order", "template": "restock", "items": [...]}
  -- e.g., {"type": "optimize_routes", "fleet_id": "..."}
  is_active BOOLEAN DEFAULT TRUE,
  execution_count INT DEFAULT 0,
  last_triggered TIMESTAMPTZ,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_automation_trigger ON automation_rules(trigger_event) WHERE is_active = TRUE;

-- 4. Product Embeddings Cache (for AI-powered product matching)
CREATE TABLE product_embedding_cache (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  embedding_model VARCHAR(50) DEFAULT 'text-embedding-3-small',
  embedding VECTOR(1536),
  input_text TEXT NOT NULL,          -- The text that was embedded
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(product_id, embedding_model)
);

CREATE INDEX idx_product_embeddings_hnsw ON product_embedding_cache
  USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64);

-- 5. Order Parsing Results (AI-parsed order interpretations)
CREATE TABLE order_parse_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID REFERENCES orders(id),
  raw_input TEXT NOT NULL,           -- Original order text/image
  input_type VARCHAR(20) DEFAULT 'text' CHECK (input_type IN ('text', 'image', 'voice', 'email', 'fax')),
  parsed_items JSONB NOT NULL DEFAULT '[]',
  confidence_score DECIMAL(5,4),     -- Overall parsing confidence
  model_used VARCHAR(50),
  processing_time_ms INT,
  human_reviewed BOOLEAN DEFAULT FALSE,
  reviewed_by UUID REFERENCES users(id),
  corrections JSONB,                 -- Human corrections to AI parsing
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_order_parse_order ON order_parse_results(order_id);
CREATE INDEX idx_order_parse_low_conf ON order_parse_results(confidence_score) WHERE confidence_score < 0.8;
