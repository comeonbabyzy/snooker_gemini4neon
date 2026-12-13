import { computeCoachPlan, computeOpponentAIShot } from './coach-planner.js';

self.onmessage = (e) => {
  const msg = e.data;
  if (!msg) return;
  if (msg.type === 'SOLVE') {
    const plan = computeCoachPlan(msg.payload);
    self.postMessage({ type: 'RESULT', jobId: msg.jobId, plan });
  } else if (msg.type === 'SOLVE_OPPONENT') {
    const p = msg.payload;
    const shot = computeOpponentAIShot(p.balls, p.targetStage, p.seqColorIndex, p.difficulty);
    self.postMessage({ type: 'OPPONENT_RESULT', jobId: msg.jobId, shot });
  }
};
