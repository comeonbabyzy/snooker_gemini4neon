import { computeCoachPlan } from './coach-planner.js';

self.onmessage = (e) => {
  const msg = e.data;
  if (!msg || msg.type !== 'SOLVE') return;
  const plan = computeCoachPlan(msg.payload);
  self.postMessage({ type: 'RESULT', jobId: msg.jobId, plan });
};
