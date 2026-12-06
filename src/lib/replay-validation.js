export const REPLAY_TIMEFRAME_SECONDS = Object.freeze({M1:60,M5:300,M15:900,M30:1800,H1:3600,H4:14400,D1:86400});
export function isSupportedReplayTimeframe(value){return typeof value==="string"&&Object.prototype.hasOwnProperty.call(REPLAY_TIMEFRAME_SECONDS,value);}
/** Whole-interval gaps permit market closures; without a session calendar, missing open-market bars cannot be proven. */
export function validateReplayRows(rows,timeframe){
 const interval=REPLAY_TIMEFRAME_SECONDS[timeframe];
 if(!interval)throw new Error("Unsupported replay timeframe: "+timeframe);
 if(!Array.isArray(rows)||rows.length===0)throw new Error("Replay dataset contains no candle rows");
 let previous=null;
 for(let i=0;i<rows.length;i++){
  const row=rows[i];if(row.sequence!==i)throw new Error("Replay sequence must start at zero and be contiguous");
  const current=row.openedAt instanceof Date?row.openedAt.getTime():new Date(row.openedAt).getTime();
  if(!Number.isFinite(current))throw new Error("Replay candle has an invalid timestamp");
  if(previous!==null){const delta=current-previous;if(delta<=0)throw new Error("Replay timestamps must be strictly increasing");if(delta%(interval*1000)!==0)throw new Error("Replay timestamp gap is not a whole multiple of "+timeframe);}
  previous=current;
 }
 return true;
}
