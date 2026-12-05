import test from "node:test";
import assert from "node:assert/strict";
import { validateReplayRows } from "./replay-validation.js";
const d=(v)=>new Date(v);
test("accepts whole timeframe multiples including market session gaps",()=>assert.equal(validateReplayRows([{sequence:0,openedAt:d("2026-01-01T00:00:00Z")},{sequence:1,openedAt:d("2026-01-01T00:05:00Z")}],"M1"),true));
test("rejects non-multiple timestamp spacing",()=>assert.throws(()=>validateReplayRows([{sequence:0,openedAt:d("2026-01-01T00:00:00Z")},{sequence:1,openedAt:d("2026-01-01T00:01:30Z")}],"M1"),/whole multiple/));
test("rejects non-zero-based or gapped sequences",()=>{assert.throws(()=>validateReplayRows([{sequence:1,openedAt:d("2026-01-01T00:00:00Z")}],"M1"),/contiguous/);assert.throws(()=>validateReplayRows([{sequence:0,openedAt:d("2026-01-01T00:00:00Z")},{sequence:2,openedAt:d("2026-01-01T00:01:00Z")}],"M1"),/contiguous/);});
test("rejects empty datasets and unsupported frames",()=>{assert.throws(()=>validateReplayRows([],"M1"),/no candle rows/);assert.throws(()=>validateReplayRows([{sequence:0,openedAt:d("2026-01-01T00:00:00Z")}],"X1"),/Unsupported/);});
