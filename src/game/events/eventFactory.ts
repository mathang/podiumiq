import type { EventId } from '../../shared/rules/dodecathlonEvents';
import type { EventLaunchContext, EventRuntimeController } from '../core/eventContract';

/**
 * Dynamically imports each event module on demand so Vite splits the 12 venues
 * into lean chunks instead of shipping one monolithic bundle.
 */
export async function createEventRuntime(
  eventId: EventId,
  ctx: EventLaunchContext
): Promise<EventRuntimeController> {
  switch (eventId) {
    case 'sprint-100m': {
      const m = await import('./sprintRuntime');
      return m.createSprintRuntime(ctx);
    }
    case 'kayak-slalom': {
      const m = await import('./slalomRuntime');
      return m.createSlalomRuntime(ctx);
    }
    case 'javelin-throw': {
      const m = await import('./javelinRuntime');
      return m.createJavelinRuntime(ctx);
    }
    case 'hurdles-110m': {
      const m = await import('./hurdlesRuntime');
      return m.createHurdlesRuntime(ctx);
    }
    case 'air-rifle-10m': {
      const m = await import('./shootingRuntime');
      return m.createShootingRuntime(ctx);
    }
    case 'swimming-200m': {
      const m = await import('./swimmingRuntime');
      return m.createSwimmingRuntime(ctx);
    }
    case 'velodrome-keirin': {
      const m = await import('./velodromeRuntime');
      return m.createVelodromeRuntime(ctx);
    }
    case 'weightlifting': {
      const m = await import('./weightliftingRuntime');
      return m.createWeightliftingRuntime(ctx);
    }
    case 'epee-fencing': {
      const m = await import('./fencingRuntime');
      return m.createFencingRuntime(ctx);
    }
    case 'sport-climbing': {
      const m = await import('./climbingRuntime');
      return m.createClimbingRuntime(ctx);
    }
    case 'platform-diving': {
      const m = await import('./divingRuntime');
      return m.createDivingRuntime(ctx);
    }
    case 'triathlon-finale': {
      const m = await import('./triathlonRuntime');
      return m.createTriathlonRuntime(ctx);
    }
  }
}
