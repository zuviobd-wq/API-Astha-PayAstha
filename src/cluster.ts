import cluster from 'node:cluster';
import os from 'node:os';
import path from 'node:path';

function resolveWorkerCount(): number {
  const raw = process.env.CLUSTER_WORKERS?.trim().toLowerCase();
  if (!raw || raw === '1') {
    return 1;
  }
  if (raw === 'auto') {
    const parallelism =
      typeof os.availableParallelism === 'function'
        ? os.availableParallelism()
        : os.cpus().length;
    return Math.max(1, Math.min(parallelism || 1, 8));
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return 1;
  }
  return Math.min(parsed, 16);
}

const workerCount = resolveWorkerCount();

// Single-worker fast path avoids unnecessary primary process overhead.
if (workerCount === 1) {
  await import('./main.js');
} else if (cluster.isPrimary) {
  const mainEntry = path.join(import.meta.dirname, 'main.js');
  cluster.schedulingPolicy = cluster.SCHED_RR;
  cluster.setupPrimary({ exec: mainEntry });

  let shuttingDown = false;
  let consecutiveFastExits = 0;
  const workerBootTimes = new Map<number, number>();

  const forkWorker = (index: number) => {
    const runMigrationsInThisWorker =
      index === 0 ? process.env.DATABASE_MIGRATIONS_RUN : 'false';

    const worker = cluster.fork({
      ...process.env,
      CLUSTER_WORKER_INDEX: String(index),
      DATABASE_MIGRATIONS_RUN: runMigrationsInThisWorker,
    });
    if (worker.id) {
      workerBootTimes.set(worker.id, Date.now());
    }
    return worker;
  };

  console.log(
    `[Cluster Primary pid=${process.pid}] Starting ${workerCount} API workers with round-robin balancing`,
  );

  const workerIndices = new Map<number, number>();
  for (let i = 0; i < workerCount; i += 1) {
    const worker = forkWorker(i);
    if (worker.id) workerIndices.set(worker.id, i);
  }

  cluster.on('exit', (worker, code, signal) => {
    const bootTime = worker.id ? (workerBootTimes.get(worker.id) ?? 0) : 0;
    const index = worker.id ? (workerIndices.get(worker.id) ?? 1) : 1;
    if (worker.id) {
      workerBootTimes.delete(worker.id);
      workerIndices.delete(worker.id);
    }

    if (shuttingDown) return;

    const uptimeMs = Date.now() - bootTime;
    consecutiveFastExits = uptimeMs < 5000 ? consecutiveFastExits + 1 : 0;
    const restartDelayMs = Math.min(30_000, consecutiveFastExits * 1000);

    console.warn(
      `[Cluster Primary] Worker pid=${worker.process.pid} exited (code=${String(code)}, signal=${String(signal)}). Respawning in ${restartDelayMs}ms`,
    );

    const timer = setTimeout(() => {
      if (shuttingDown) return;
      const replacement = forkWorker(index);
      if (replacement.id) workerIndices.set(replacement.id, index);
    }, restartDelayMs);
    timer.unref();
  });

  const shutdownAll = (signal: NodeJS.Signals) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(
      `[Cluster Primary] Received ${signal}, gracefully draining ${Object.keys(cluster.workers ?? {}).length} workers...`,
    );

    for (const worker of Object.values(cluster.workers ?? {})) {
      worker?.kill(signal);
    }

    const forceTimer = setTimeout(() => {
      console.error('[Cluster Primary] Force exiting after 25s drain timeout');
      process.exit(1);
    }, 25_000);
    forceTimer.unref();

    const checkInterval = setInterval(() => {
      const alive = Object.values(cluster.workers ?? {}).filter(Boolean).length;
      if (alive === 0) {
        clearInterval(checkInterval);
        clearTimeout(forceTimer);
        process.exit(0);
      }
    }, 200);
    checkInterval.unref();
  };

  // Zero-downtime rolling worker reload on SIGUSR2
  process.on('SIGUSR2', () => {
    if (shuttingDown) return;
    const activeWorkers = Object.values(cluster.workers ?? {}).filter(
      (w): w is NonNullable<typeof w> => Boolean(w),
    );
    console.log(
      `[Cluster Primary] Rolling reload started across ${activeWorkers.length} workers`,
    );

    const restartNext = (cursor: number) => {
      if (shuttingDown || cursor >= activeWorkers.length) return;
      const oldWorker = activeWorkers[cursor];
      const idx = oldWorker.id ? (workerIndices.get(oldWorker.id) ?? 1) : 1;
      const fresh = forkWorker(idx);
      if (fresh.id) workerIndices.set(fresh.id, idx);

      fresh.once('listening', () => {
        oldWorker.disconnect();
        const killFallback = setTimeout(() => {
          if (!oldWorker.isDead()) oldWorker.kill('SIGTERM');
        }, 10_000);
        killFallback.unref();
        oldWorker.once('exit', () => {
          clearTimeout(killFallback);
          restartNext(cursor + 1);
        });
      });
    };

    restartNext(0);
  });

  process.once('SIGTERM', () => shutdownAll('SIGTERM'));
  process.once('SIGINT', () => shutdownAll('SIGINT'));
} else {
  await import('./main.js');
}
