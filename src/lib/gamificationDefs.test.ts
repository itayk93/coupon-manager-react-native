import { describe, expect, it } from 'vitest';
import * as clientDefs from './gamificationDefs';
import * as serverDefs from '../../supabase/functions/_shared/gamificationDefs';

describe('gamificationDefs client/server mirror', () => {
  it('matches QUEST_DEFINITIONS', () => {
    expect(clientDefs.QUEST_DEFINITIONS).toEqual(serverDefs.QUEST_DEFINITIONS);
  });

  it('matches LEVEL_THRESHOLDS', () => {
    expect(clientDefs.LEVEL_THRESHOLDS).toEqual(serverDefs.LEVEL_THRESHOLDS);
  });

  it('matches STREAK_MILESTONE_XP', () => {
    expect(clientDefs.STREAK_MILESTONE_XP).toEqual(serverDefs.STREAK_MILESTONE_XP);
  });

  it('matches BADGE_CATALOG', () => {
    expect(clientDefs.BADGE_CATALOG).toEqual(serverDefs.BADGE_CATALOG);
  });
});
