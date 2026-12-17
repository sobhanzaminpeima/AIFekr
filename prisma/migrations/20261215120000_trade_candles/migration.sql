-- AIFekr Trade market data. Additive only: a new table.
CREATE TABLE "TradeCandle" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "symbol" TEXT NOT NULL,
    "interval" TEXT NOT NULL,
    "t" DATETIME NOT NULL,
    "o" REAL NOT NULL,
    "h" REAL NOT NULL,
    "l" REAL NOT NULL,
    "c" REAL NOT NULL,
    "v" REAL,
    "source" TEXT NOT NULL DEFAULT 'twelvedata',
    "fetchedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "TradeCandle_symbol_interval_t_key" ON "TradeCandle"("symbol", "interval", "t");
CREATE INDEX "TradeCandle_symbol_interval_idx" ON "TradeCandle"("symbol", "interval");
