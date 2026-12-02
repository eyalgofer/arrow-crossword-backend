import { Response } from 'express';
import mongoose from 'mongoose';
import { Puzzle } from '../models/Puzzle';
import { PuzzlePackage } from '../models/PuzzlePackage';
import { UserPuzzleProgress } from '../models/UserPuzzleProgress';
import { DailyPuzzle } from '../models/DailyPuzzle';
import { FavPuzzle } from '../models/FavPuzzle';
import { CategoryPuzzle } from '../models/CategoryPuzzle';
import { User } from '../models/User';
import { AuthRequest, ProgressSummary } from '../types';
import { resolveLanguage, languageFilter } from '../utils/language';
import { withoutSingleWordEnumeration } from '../utils/enumeration';
import { dailyGameDateString, liveDailyKey } from '../utils/dailyClock';
import { isTodaysDailyPuzzle } from '../utils/dailyPuzzleUtils';
import {
  applyDailyStreak,
  deriveDailyPuzzleStatsFromProgress,
  effectiveCurrentStreak,
  emptyDailyPuzzleStats,
  toLocalDateString,
} from '../utils/dailyPuzzleStats';
import { countsTowardFastestTime } from '../utils/dailyHints';
import { buildPuzzlePreview, FAV_PICK_ACCENTS, PREVIEW_PUZZLE_SELECT, toCardDifficulty } from '../utils/puzzlePreview';
import { attachOpenerClueIds } from '../services/packageCatalog';
import { FIRST_DAILY_SOLVER_BONUS, completionCoinReward, dailyHintCost, dailyHintLimitFor } from '../constants/daily';
import { purchasePuzzleHint } from '../services/dailyHints';
import { buildDailyResult, maybeClaimOvernightFastest } from '../services/dailyResult';
import { loadDailyProfilePlacements } from '../services/dailyProfileStats';
import {
  applyStarterClues,
  firstPackageHeadStart,
  puzzleProgressPercent,
  starterClueIdsForPuzzle,
} from '../services/starterClues';
import { toDailyCard, viewerProgress } from '../services/dailyCard';
import { entityTag, sendConditionalJson, sendNotModified } from '../utils/conditionalGet';
import { toIdString } from '../utils/objectId';
import {
  dailyCardKey,
  invalidateCommunity,
  invalidateUserProgress,
  matchingStamp,
  readEpochs,
  readViewerStamp,
  rememberSolvedEtag,
  rememberViewerCard,
} from '../services/playTabStamp';

export const getPuzzles = async (req: AuthRequest, res: Response) => {
  try {
    const { difficulty, category, packageId, limit = 30 } = req.query;

    // Query for puzzles where isActive is not false (handles true, undefined, and null)
    const query: any = { isActive: { $ne: false } };
    if (difficulty) query.difficulty = difficulty;
    if (category) query.category = category;

    // Serve content in the user's language (Hebrew for Israeli users).
    // When a specific package is requested its puzzles already share the
    // package's language, so no extra filter is applied there.
    if (!packageId) {
      query.language = languageFilter(resolveLanguage(req));
    }

    // If packageId is provided, fetch puzzles in the order defined by the package
    if (packageId) {
      const puzzlePackage = await PuzzlePackage.findById(packageId).lean();
      
      if (!puzzlePackage) {
        return res.status(404).json({ error: 'Package not found' });
      }

      // Filter to puzzles in this package
      query._id = { $in: puzzlePackage.puzzleIds };

      const puzzles = await Puzzle.find(query)
        .select('-clues.across.answer -clues.down.answer')
        .limit(parseInt(limit as string))
        .lean();

      // Sort puzzles to match the order in puzzleIds array
      const puzzleIdOrder = new Map(
        puzzlePackage.puzzleIds.map((id, index) => [id.toString(), index])
      );
      
      puzzles.sort((a, b) => {
        const orderA = puzzleIdOrder.get(a._id.toString()) ?? Number.MAX_SAFE_INTEGER;
        const orderB = puzzleIdOrder.get(b._id.toString()) ?? Number.MAX_SAFE_INTEGER;
        return orderA - orderB;
      });

      return res.json({
        puzzles: puzzles.map(puzzle => ({
          ...puzzle,
          puzzleItems: (puzzle.puzzleItems || []).map(item => withoutSingleWordEnumeration(item)),
        })),
      });
    }

    const puzzles = await Puzzle.find(query)
      .select('-clues.across.answer -clues.down.answer')
      .limit(parseInt(limit as string));

    res.json({
      puzzles: puzzles.map(puzzle => {
        const data = puzzle.toObject();
        data.puzzleItems = (data.puzzleItems || []).map(item => withoutSingleWordEnumeration(item));
        return data;
      }),
    });
  } catch (error) {
    console.error('Get puzzles error:', error);
    res.status(500).json({ error: 'Failed to get puzzles' });
  }
};

export const getDailyPuzzle = async (req: AuthRequest, res: Response) => {
  try {
    if (req.query.card === '1') {
      await sendDailyCard(req, res);
      return;
    }

    const { year, dayOfYear } = liveDailyKey();

    const language = resolveLanguage(req);

    // Try to find the daily puzzle for today in the user's language
    let dailyPuzzle = await DailyPuzzle.findOne({ dayOfYear, year, language: languageFilter(language) })
      .populate('puzzleId');

    // If no puzzle assigned for today, fallback to first available puzzle
    // in the user's language, then to any active puzzle
    // (This handles cases where daily puzzles haven't been set up yet)
    if (!dailyPuzzle) {
      let fallbackPuzzle = await Puzzle.findOne({ isActive: { $ne: false }, language: languageFilter(language) })
        .select('-clues.across.answer -clues.down.answer')
        .sort({ createdAt: 1 });

      if (!fallbackPuzzle && language !== 'en') {
        fallbackPuzzle = await Puzzle.findOne({ isActive: { $ne: false } })
          .select('-clues.across.answer -clues.down.answer')
          .sort({ createdAt: 1 });
      }

      if (!fallbackPuzzle) {
        return res.status(404).json({ error: 'No daily puzzle available' });
      }

      const data = fallbackPuzzle.toObject();
      data.puzzleItems = (data.puzzleItems || []).map(item => withoutSingleWordEnumeration(item));
      return res.json({
        puzzle: {
          ...data,
          gameDate: dailyGameDateString(),
        },
      });
    }

    const puzzle = dailyPuzzle.puzzleId as any;
    if (!puzzle) {
      return res.status(404).json({ error: 'Daily puzzle reference is invalid' });
    }

    const data = puzzle.toObject();
    data.puzzleItems = (data.puzzleItems || []).map((item: { enumeration?: number[] }) =>
      withoutSingleWordEnumeration(item)
    );
    res.json({
      puzzle: {
        ...data,
        clues: puzzle.clues,
        dailyPuzzleDate: dailyPuzzle.date,
        dayOfYear: dailyPuzzle.dayOfYear,
        gameDate: dailyGameDateString(),
      },
    });
  } catch (error) {
    console.error('Get daily puzzle error:', error);
    res.status(500).json({ error: 'Failed to get daily puzzle' });
  }
};

/**
 * Play-tab daily card. `?card=1` only. Shipped apps omit it and still receive the crossword.
 */
async function storeStamp(remember: () => Promise<void>): Promise<void> {
  try {
    await remember();
  } catch (error) {
    console.error('Failed to store play-tab stamp:', error);
  }
}

async function loadViewerContext(req: AuthRequest): Promise<{
  userId: string;
  epochs: Awaited<ReturnType<typeof readEpochs>>;
  viewer: Awaited<ReturnType<typeof readViewerStamp>> | null;
}> {
  const user = await User.findOne({ firebaseUid: req.user!.uid }).select('_id').lean();
  const userId = user ? toIdString(user._id) ?? String(user._id) : '';
  const [epochs, viewer] = await Promise.all([
    readEpochs(),
    userId ? readViewerStamp(userId) : Promise.resolve(null),
  ]);
  return { userId, epochs, viewer };
}

async function sendDailyCard(req: AuthRequest, res: Response) {
  const { year, dayOfYear } = liveDailyKey();
  const language = resolveLanguage(req);
  const user = await User.findOne({ firebaseUid: req.user!.uid }).select('_id').lean();
  const userId = user ? toIdString(user._id) ?? String(user._id) : '';
  const [epochs, viewer] = await Promise.all([
    readEpochs(),
    userId ? readViewerStamp(userId) : Promise.resolve(null),
  ]);
  const cardKey = dailyCardKey(language, year, dayOfYear);
  const cached = viewer
    ? matchingStamp(viewer.cards.daily?.[cardKey], req.headers['if-none-match'], {
        catalog: epochs.catalog,
        daily: epochs.daily,
        progress: viewer.generation,
      })
    : null;
  if (cached) {
    sendNotModified(res, cached);
    return;
  }

  const assigned = await DailyPuzzle.findOne({
    dayOfYear,
    year,
    language: languageFilter(language),
  })
    .select('puzzleId')
    .lean();

  let puzzle = assigned?.puzzleId
    ? await Puzzle.findById(assigned.puzzleId).select('_id difficulty grid').lean()
    : null;

  if (!puzzle) {
    puzzle = await Puzzle.findOne({
      isActive: { $ne: false },
      language: languageFilter(language),
    })
      .select('_id difficulty grid')
      .sort({ createdAt: 1 })
      .lean();
  }
  if (!puzzle && language !== 'en') {
    puzzle = await Puzzle.findOne({ isActive: { $ne: false } })
      .select('_id difficulty grid')
      .sort({ createdAt: 1 })
      .lean();
  }
  if (!puzzle) {
    res.status(404).json({ error: 'No daily puzzle available' });
    return;
  }

  const progress = user
    ? await UserPuzzleProgress.findOne({ userId: user._id, puzzleId: puzzle._id })
        .select('isCompleted completedCluesCount totalClues bestTime elapsedTime')
        .lean()
    : null;

  const body = { puzzle: toDailyCard(puzzle, progress) };
  const etag = entityTag(body);
  if (userId && viewer) {
    await storeStamp(() =>
      rememberViewerCard(userId, 'daily', cardKey, viewer.generation, {
        etag,
        catalog: epochs.catalog,
        daily: epochs.daily,
        progress: viewer.generation,
      })
    );
  }
  sendConditionalJson(req, res, etag, body);
}

async function withViewerProgress<T extends { id: string }>(
  req: AuthRequest,
  picks: T[]
): Promise<Array<T & ReturnType<typeof viewerProgress>>> {
  const user = await User.findOne({ firebaseUid: req.user!.uid }).select('_id').lean();
  const rows = user && picks.length
    ? await UserPuzzleProgress.find({
        userId: user._id,
        puzzleId: { $in: picks.map((pick) => pick.id) },
      })
        .select('puzzleId isCompleted completedCluesCount totalClues')
        .lean()
    : [];
  const byId = new Map(rows.map((row) => [String(row.puzzleId), row]));
  return picks.map((pick) => ({ ...pick, ...viewerProgress(byId.get(pick.id)) }));
}

/**
 * GET /api/puzzles/daily/solved-count
 * Community stats for today's daily puzzle (request language). Public.
 */
export const getDailyPuzzleSolvedCount = async (req: AuthRequest, res: Response) => {
  try {
    const { year, dayOfYear } = liveDailyKey();
    const language = resolveLanguage(req);
    const epochs = await readEpochs();
    const solvedKey = dailyCardKey(language, year, dayOfYear);
    const cached = matchingStamp(
      { etag: epochs.solvedEtags[solvedKey] },
      req.headers['if-none-match'],
      {}
    );
    if (cached) {
      sendNotModified(res, cached);
      return;
    }

    const dailyPuzzle = await DailyPuzzle.findOne({
      dayOfYear,
      year,
      language: languageFilter(language),
    }).select('puzzleId').lean();

    if (!dailyPuzzle) {
      const empty = { solvedCount: 0, fastestSeconds: null };
      const etag = entityTag(empty);
      await storeStamp(() => rememberSolvedEtag(solvedKey, epochs.community, epochs.daily, etag));
      sendConditionalJson(req, res, etag, empty);
      return;
    }

    const [stats] = await UserPuzzleProgress.aggregate<{
      solvedCount: number;
      fastestSeconds: number | null;
    }>([
      { $match: { puzzleId: dailyPuzzle.puzzleId, isCompleted: true } },
      {
        $group: {
          _id: null,
          solvedCount: { $sum: 1 },
          fastestSeconds: {
            $min: {
              $cond: [{ $gt: ['$bestTime', 0] }, '$bestTime', null],
            },
          },
        },
      },
    ]);

    const fastest = stats?.fastestSeconds;
    const fastestSeconds =
      typeof fastest === 'number' && Number.isFinite(fastest)
        ? Math.floor(fastest)
        : null;

    const body = {
      solvedCount: stats?.solvedCount ?? 0,
      fastestSeconds,
    };
    const etag = entityTag(body);
    await storeStamp(() => rememberSolvedEtag(solvedKey, epochs.community, epochs.daily, etag));
    sendConditionalJson(req, res, etag, body);
  } catch (error) {
    console.error('Get daily puzzle solved count error:', error);
    res.status(500).json({ error: 'Failed to get daily puzzle solved count' });
  }
};

/**
 * GET /api/puzzles/daily/stats
 * Lifetime daily-puzzle stats for the authenticated user (profile card).
 *
 * Prefers the denormalized counter on the user, but derives from completed
 * daily progress when that counter is still empty (pre-feature completes).
 */
export const getDailyPuzzleStats = async (req: AuthRequest, res: Response) => {
  try {
    const user = await User.findOne({ firebaseUid: req.user!.uid }).select(
      'dailyPuzzleStats'
    );

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    let stats = user.dailyPuzzleStats ?? emptyDailyPuzzleStats();

    // Backfill from progress when the counter was never written (legacy completes).
    if (!stats.solvedCount) {
      const dailyPuzzleIds = await DailyPuzzle.distinct('puzzleId');
      if (dailyPuzzleIds.length > 0) {
        const completes = await UserPuzzleProgress.find({
          userId: user._id,
          puzzleId: { $in: dailyPuzzleIds },
          isCompleted: true,
        })
          .select('bestTime lastPlayedAt hintsUsed')
          .lean();

        const derived = deriveDailyPuzzleStatsFromProgress(completes);
        if (derived.solvedCount > 0) {
          stats = derived;
          user.dailyPuzzleStats = derived;
          user.markModified('dailyPuzzleStats');
          await user.save();
        }
      }
    }

    const placement = await loadDailyProfilePlacements(user._id);
    if ((stats.solvedCount ?? 0) !== placement.solvedCount) {
      stats.solvedCount = placement.solvedCount;
      user.dailyPuzzleStats = stats;
      user.markModified('dailyPuzzleStats');
      await user.save();
    }

    res.json({
      solvedCount: placement.solvedCount,
      fastestSeconds: stats.fastestSeconds ?? null,
      currentStreak: effectiveCurrentStreak(stats),
      wins: placement.wins,
      coinsWon: placement.coinsWon,
      bestPlacement: placement.bestPlacement,
      last7: placement.last7,
    });
  } catch (error) {
    console.error('Get daily puzzle stats error:', error);
    res.status(500).json({ error: 'Failed to get daily puzzle stats' });
  }
};

/**
 * GET /api/puzzles/favorites
 * Curated weekly picks for the Play tab. Lean card payload only.
 */
export const getFavoritePuzzles = async (req: AuthRequest, res: Response) => {
  try {
    const language = resolveLanguage(req);
    const { userId, epochs, viewer } = await loadViewerContext(req);
    const cached = viewer
      ? matchingStamp(viewer.cards.favorites?.[language], req.headers['if-none-match'], {
          catalog: epochs.catalog,
          progress: viewer.generation,
          picks: epochs.picks,
          community: epochs.community,
        })
      : null;
    if (cached) {
      sendNotModified(res, cached);
      return;
    }
    const favs = await FavPuzzle.find({
      language: languageFilter(language),
      isActive: { $ne: false },
    })
      .sort({ order: 1 })
      .populate({ path: 'puzzleId', select: PREVIEW_PUZZLE_SELECT })
      .lean();

    const active = favs.filter((fav) => fav.puzzleId);
    const puzzleIds = active.map((fav) => (fav.puzzleId as any)._id);

    const counts = puzzleIds.length
      ? await UserPuzzleProgress.aggregate<{ _id: unknown; count: number }>([
          { $match: { puzzleId: { $in: puzzleIds }, isCompleted: true } },
          { $group: { _id: '$puzzleId', count: { $sum: 1 } } },
        ])
      : [];
    const solvedByPuzzle = new Map(counts.map((row) => [String(row._id), row.count]));

    const picks = active.map((fav, index) => {
      const puzzle = fav.puzzleId as any;
      const preview = buildPuzzlePreview(puzzle.grid, puzzle.puzzleItems || []);
      const accent = fav.accent || FAV_PICK_ACCENTS[index % FAV_PICK_ACCENTS.length];
      return {
        id: String(puzzle._id),
        gridSize: preview.gridSize,
        difficulty: toCardDifficulty(puzzle.difficulty),
        solvedCount: solvedByPuzzle.get(String(puzzle._id)) ?? 0,
        ...(fav.badge ? { badge: fav.badge } : {}),
        accent,
        shape: preview.shape,
        letters: preview.letters,
      };
    });

    const body = { picks: await withViewerProgress(req, picks) };
    const etag = entityTag(body);
    if (userId && viewer) {
      await storeStamp(() =>
        rememberViewerCard(userId, 'favorites', language, viewer.generation, {
          etag,
          catalog: epochs.catalog,
          progress: viewer.generation,
          picks: epochs.picks,
          community: epochs.community,
        })
      );
    }
    sendConditionalJson(req, res, etag, body);
  } catch (error) {
    console.error('Get favorite puzzles error:', error);
    res.status(500).json({ error: 'Failed to get favorite puzzles' });
  }
};

/**
 * GET /api/puzzles/categories
 * One text board per Hebrew clue category. Lean card payload, same shape as favorites.
 */
export const getCategoryPuzzles = async (req: AuthRequest, res: Response) => {
  try {
    const language = resolveLanguage(req);
    if (language !== 'he') {
      return res.json({ picks: [] });
    }

    const { userId, epochs, viewer } = await loadViewerContext(req);
    const cached = viewer
      ? matchingStamp(viewer.cards.categories?.[language], req.headers['if-none-match'], {
          catalog: epochs.catalog,
          progress: viewer.generation,
          picks: epochs.picks,
          community: epochs.community,
        })
      : null;
    if (cached) {
      sendNotModified(res, cached);
      return;
    }

    const rows = await CategoryPuzzle.find({
      language: 'he',
      isActive: { $ne: false },
    })
      .sort({ order: 1 })
      .populate({ path: 'puzzleId', select: PREVIEW_PUZZLE_SELECT })
      .lean();

    const active = rows.filter((row) => row.puzzleId);
    const puzzleIds = active.map((row) => (row.puzzleId as any)._id);

    const counts = puzzleIds.length
      ? await UserPuzzleProgress.aggregate<{ _id: unknown; count: number }>([
          { $match: { puzzleId: { $in: puzzleIds }, isCompleted: true } },
          { $group: { _id: '$puzzleId', count: { $sum: 1 } } },
        ])
      : [];
    const solvedByPuzzle = new Map(counts.map((row) => [String(row._id), row.count]));

    const picks = active.map((row, index) => {
      const puzzle = row.puzzleId as any;
      const preview = buildPuzzlePreview(puzzle.grid, puzzle.puzzleItems || []);
      const accent = row.accent || FAV_PICK_ACCENTS[index % FAV_PICK_ACCENTS.length];
      return {
        id: String(puzzle._id),
        gridSize: preview.gridSize,
        difficulty: toCardDifficulty(puzzle.difficulty),
        solvedCount: solvedByPuzzle.get(String(puzzle._id)) ?? 0,
        accent,
        shape: preview.shape,
        letters: preview.letters,
        category: row.category,
        label: row.label,
      };
    });

    const body = { picks: await withViewerProgress(req, picks) };
    const etag = entityTag(body);
    if (userId && viewer) {
      await storeStamp(() =>
        rememberViewerCard(userId, 'categories', language, viewer.generation, {
          etag,
          catalog: epochs.catalog,
          progress: viewer.generation,
          picks: epochs.picks,
          community: epochs.community,
        })
      );
    }
    sendConditionalJson(req, res, etag, body);
  } catch (error) {
    console.error('Get category puzzles error:', error);
    res.status(500).json({ error: 'Failed to get category puzzles' });
  }
};

export const getRandomPuzzle = async (req: AuthRequest, res: Response) => {
  try {
    const language = resolveLanguage(req);
    let randomPuzzle = await Puzzle.findOne({ isActive: { $ne: false }, language: languageFilter(language) })
        .sort({ createdAt: 1 });
    if (!randomPuzzle && language !== 'en') {
      randomPuzzle = await Puzzle.findOne({ isActive: { $ne: false } }).sort({ createdAt: 1 });
    }
    console.log(`✅ Returning puzzle ID: ${randomPuzzle?._id.toString()}`);
    res.json({ puzzleId: randomPuzzle?._id.toString() });
  } catch (error) {
    console.error('Get random puzzle error:', error);
    res.status(500).json({ error: 'Failed to get random puzzle' });
  }
};

export const getPuzzle = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;

    const puzzle = await Puzzle.findById(id);

    if (!puzzle) {
      return res.status(404).json({ error: 'Puzzle not found' });
    }

    const data = puzzle.toObject();
        data.puzzleItems = (data.puzzleItems || []).map(item => withoutSingleWordEnumeration(item));
    data.coinReward = completionCoinReward(data.coinReward);
    res.json({ puzzle: data });
  } catch (error) {
    console.error('Get puzzle error:', error);
    res.status(500).json({ error: 'Failed to get puzzle' });
  }
};

/**
 * POST /api/puzzles/:puzzleId/progress
 * Save or update the user's progress on a specific puzzle (upsert)
 * Accepts completedClueIds: string[] (format: "number|direction")
 */
export const saveProgress = async (req: AuthRequest, res: Response) => {
  try {
    const { puzzleId } = req.params;
    const { completedClueIds, completedCluesCount, totalClues, isCompleted, elapsedTime, bestTime } = req.body;

    // Validate that completedClueIds is provided and is an array
    if (completedClueIds === undefined || !Array.isArray(completedClueIds)) {
      return res.status(400).json({ error: 'completedClueIds must be provided as an array' });
    }

    const user = await User.findOne({ firebaseUid: req.user!.uid });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Verify the puzzle exists
    const puzzle = await Puzzle.findById(puzzleId);
    if (!puzzle) {
      return res.status(404).json({ error: 'Puzzle not found' });
    }

    const now = new Date();
    const starterIds = await starterClueIdsForPuzzle(puzzle);
    const seeded = applyStarterClues({
      completedClueIds,
      completedCluesCount,
      isCompleted: isCompleted === true,
      starterIds,
    });

    // Atomic upsert avoids VersionError when the client autosaves progress
    // concurrently with complete / another progress write.
    const existing = await UserPuzzleProgress.findOne({
      userId: user._id,
      puzzleId,
    })
      .select('hintsUsed bestTime isCompleted')
      .lean();

    const $set: Record<string, unknown> = {
      completedClueIds: seeded.completedClueIds,
      lastPlayedAt: now,
    };
    if (completedCluesCount !== undefined || starterIds.length > 0) {
      $set.completedCluesCount = seeded.completedCluesCount;
    }
    if (totalClues !== undefined) $set.totalClues = totalClues;
    if (isCompleted !== undefined) $set.isCompleted = isCompleted;
    if (elapsedTime !== undefined) $set.elapsedTime = elapsedTime;

    // Fastest time follows the stored hint counter, never a client-sent hintsUsed.
    const shouldSetBestTime =
      countsTowardFastestTime(existing?.hintsUsed) &&
      bestTime !== undefined &&
      bestTime !== null &&
      (existing?.bestTime == null || bestTime < existing.bestTime);
    if (shouldSetBestTime) {
      $set.bestTime = bestTime;
    }

    const $setOnInsert: Record<string, unknown> = {
      userId: user._id,
      puzzleId,
      hintsUsed: 0,
    };
    // Only set defaults on insert when not already provided in $set (Mongo forbids overlap).
    if ($set.completedCluesCount === undefined) $setOnInsert.completedCluesCount = 0;
    if (totalClues === undefined) $setOnInsert.totalClues = puzzle.puzzleItems.length;
    if (isCompleted === undefined) $setOnInsert.isCompleted = false;
    if (elapsedTime === undefined) $setOnInsert.elapsedTime = 0;
    if (!shouldSetBestTime) $setOnInsert.bestTime = bestTime ?? null;

    const progress = await UserPuzzleProgress.findOneAndUpdate(
      { userId: user._id, puzzleId },
      { $set, $setOnInsert },
      { upsert: true, new: true }
    );

    if (!progress) {
      return res.status(500).json({ error: 'Failed to save progress' });
    }

    const hintLimit = (await isTodaysDailyPuzzle(puzzleId)) ? dailyHintLimitFor(user.proUntil) : null;
    const hintsUsed = progress.hintsUsed ?? 0;
    invalidateUserProgress(user._id);
    if (
      ($set.isCompleted !== undefined && $set.isCompleted !== existing?.isCompleted) ||
      shouldSetBestTime
    ) {
      invalidateCommunity();
    }

    res.json({
      success: true,
      progress: {
        puzzleId: progress.puzzleId,
        completedClueIds: progress.completedClueIds,
        completedCluesCount: progress.completedCluesCount,
        totalClues: progress.totalClues,
        isCompleted: progress.isCompleted,
        lastPlayedAt: progress.lastPlayedAt,
        elapsedTime: progress.elapsedTime,
        bestTime: progress.bestTime,
        hintsUsed,
        hintLimit
      },
      hintsUsed,
      hintLimit
    });
  } catch (error) {
    console.error('Save progress error:', error);
    res.status(500).json({ error: 'Failed to save progress' });
  }
};

/**
 * GET /api/puzzles/:puzzleId/progress
 * Get the user's progress on a specific puzzle
 */
export const getProgress = async (req: AuthRequest, res: Response) => {
  try {
    const { puzzleId } = req.params;

    const user = await User.findOne({ firebaseUid: req.user!.uid });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Verify the puzzle exists
    const puzzle = await Puzzle.findById(puzzleId);
    if (!puzzle) {
      return res.status(404).json({ error: 'Puzzle not found' });
    }

    const progress = await UserPuzzleProgress.findOne({
      userId: user._id,
      puzzleId
    });

    const starterIds = await starterClueIdsForPuzzle(puzzle);
    const hintLimit = (await isTodaysDailyPuzzle(puzzleId)) ? dailyHintLimitFor(user.proUntil) : null;
    const hintsUsed = progress?.hintsUsed ?? 0;

    if (!progress) {
      if (starterIds.length === 0) {
        return res.json({ progress: null, hintsUsed, hintLimit });
      }
      const seeded = applyStarterClues({ starterIds });
      return res.json({
        progress: {
          puzzleId: puzzle._id,
          completedClueIds: seeded.completedClueIds,
          completedCluesCount: seeded.completedCluesCount,
          totalClues: puzzle.puzzleItems.length,
          isCompleted: false,
          lastPlayedAt: null,
          elapsedTime: 0,
          bestTime: null,
          hintsUsed,
          hintLimit
        },
        hintsUsed,
        hintLimit
      });
    }

    const seeded = applyStarterClues({
      completedClueIds: progress.completedClueIds,
      completedCluesCount: progress.completedCluesCount,
      isCompleted: progress.isCompleted,
      starterIds,
    });

    res.json({
      progress: {
        puzzleId: progress.puzzleId,
        completedClueIds: seeded.completedClueIds,
        completedCluesCount: seeded.completedCluesCount,
        totalClues: progress.totalClues,
        isCompleted: progress.isCompleted,
        lastPlayedAt: progress.lastPlayedAt,
        elapsedTime: progress.elapsedTime,
        bestTime: progress.bestTime,
        hintsUsed,
        hintLimit
      },
      hintsUsed,
      hintLimit
    });
  } catch (error) {
    console.error('Get progress error:', error);
    res.status(500).json({ error: 'Failed to get progress' });
  }
};

/**
 * GET /api/puzzles/progress
 * Get progress summaries for all puzzles the user has played
 */
export const getAllProgress = async (req: AuthRequest, res: Response) => {
  try {
    const user = await User.findOne({ firebaseUid: req.user!.uid });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const [progressList, headStart] = await Promise.all([
      UserPuzzleProgress.find({ userId: user._id })
        .select('puzzleId isCompleted completedCluesCount totalClues bestTime lastPlayedAt')
        .lean(),
      firstPackageHeadStart(resolveLanguage(req)),
    ]);
    await attachOpenerClueIds(user._id, headStart, progressList);

    const summaries: ProgressSummary[] = progressList.map((p) => {
      const puzzleId = p.puzzleId.toString();
      const isHeadStart = headStart?.puzzleId === puzzleId && !p.isCompleted;
      const progressPercent = puzzleProgressPercent({
        isCompleted: p.isCompleted,
        completedClueIds: isHeadStart ? p.completedClueIds : undefined,
        completedCluesCount: p.completedCluesCount,
        totalClues: p.totalClues || (isHeadStart ? headStart.totalClues : 0),
        starterIds: isHeadStart ? headStart.starterIds : undefined,
      });

      return {
        puzzleId,
        progress: progressPercent,
        isCompleted: p.isCompleted,
        isInProgress: progressPercent > 0 && !p.isCompleted,
        bestTime: p.bestTime,
        lastPlayedAt: p.lastPlayedAt
      };
    });

    if (
      headStart &&
      headStart.starterIds.length > 0 &&
      !summaries.some(summary => summary.puzzleId === headStart.puzzleId)
    ) {
      const progressPercent = puzzleProgressPercent({
        totalClues: headStart.totalClues,
        starterIds: headStart.starterIds,
      });
      if (progressPercent > 0) {
        summaries.push({
          puzzleId: headStart.puzzleId,
          progress: progressPercent,
          isCompleted: false,
          isInProgress: true,
          bestTime: null,
          lastPlayedAt: null,
        });
      }
    }

    res.json({ progress: summaries });
  } catch (error) {
    console.error('Get all progress error:', error);
    res.status(500).json({ error: 'Failed to get progress' });
  }
};

/**
 * POST /api/puzzles/:puzzleId/complete
 * Mark a puzzle as completed with the final time
 */
export const completePuzzle = async (req: AuthRequest, res: Response) => {
  try {
    const { puzzleId } = req.params;
    const { completionTime } = req.body;

    if (typeof completionTime !== 'number' || completionTime < 0) {
      return res.status(400).json({ error: 'Invalid completion time' });
    }

    const user = await User.findOne({ firebaseUid: req.user!.uid });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const puzzle = await Puzzle.findById(puzzleId);
    if (!puzzle) {
      return res.status(404).json({ error: 'Puzzle not found' });
    }

    const existingProgress = await UserPuzzleProgress.findOne({
      userId: user._id,
      puzzleId,
    })
      .select('hintsUsed bestTime dailyStatsCounted isCompleted createdAt')
      .lean();

    const recordFastest = countsTowardFastestTime(existingProgress?.hintsUsed);
    const isTodaysDaily = await isTodaysDailyPuzzle(puzzleId);
    const isDailyPuzzle = isTodaysDaily || (await DailyPuzzle.exists({ puzzleId })) != null;
    // Progress is often marked complete before /complete, so isCompleted alone cannot
    // tell a first solve from a replay. A row created on an earlier day was already solved.
    const createdBeforeToday =
      existingProgress?.createdAt != null &&
      toLocalDateString(new Date(existingProgress.createdAt)) < toLocalDateString();
    const alreadyCounted =
      existingProgress?.dailyStatsCounted === true ||
      (existingProgress?.isCompleted === true && createdBeforeToday);
    // Today's daily ranks/prizes include hinted runs; other puzzles keep the old rule.
    const recordBestTime = recordFastest || isTodaysDaily;
    let coinsAwarded = 0;
    let isFirstSolver = false;
    let userNeedsSave = false;

    // Generate all completed clue IDs in format "number|direction"
    const allCompletedClueIds = puzzle.puzzleItems.map(
      item => `${item.number}|${item.direction}`
    );

    // Temporary: do not gate on progress.isCompleted. Clients often mark completed via
    // POST /progress before /complete, which previously skipped coins and dailyResult.
    // Atomic update avoids VersionError when autosave races with /complete.
    let nextBestTime: number | null;
    if (!recordBestTime) {
      nextBestTime = null;
    } else if (
      existingProgress?.bestTime == null ||
      completionTime < existingProgress.bestTime
    ) {
      nextBestTime = completionTime;
    } else {
      nextBestTime = existingProgress.bestTime;
    }

    const progress = await UserPuzzleProgress.findOneAndUpdate(
      { userId: user._id, puzzleId },
      {
        $set: {
          isCompleted: true,
          completedCluesCount: puzzle.puzzleItems.length,
          totalClues: puzzle.puzzleItems.length,
          completedClueIds: allCompletedClueIds,
          bestTime: nextBestTime,
          elapsedTime: completionTime,
          lastPlayedAt: new Date(),
          ...(isDailyPuzzle ? { dailyStatsCounted: true } : {}),
        },
        $setOnInsert: {
          userId: user._id,
          puzzleId,
          hintsUsed: 0,
        },
      },
      { upsert: true, new: true }
    );

    if (!progress) {
      return res.status(500).json({ error: 'Failed to complete puzzle' });
    }

    coinsAwarded = completionCoinReward(puzzle.coinReward);
    user.coins += coinsAwarded;
    user.stats.totalGames += 1;
    user.stats.totalTime += completionTime;
    user.stats.averageTime = user.stats.totalTime / user.stats.totalGames;

    if (
      recordFastest &&
      (user.stats.fastestTime === 0 || completionTime < user.stats.fastestTime)
    ) {
      user.stats.fastestTime = completionTime;
    }

    userNeedsSave = true;

    // Lifetime daily-puzzle stats (profile card) + first-solver bonus.
    // A replay updates fastest time and today's rank, not the unique solve count or streak.
    if (isDailyPuzzle) {
      if (!user.dailyPuzzleStats) {
        user.dailyPuzzleStats = emptyDailyPuzzleStats();
      }

      if (!alreadyCounted) {
        user.dailyPuzzleStats.solvedCount += 1;
        applyDailyStreak(user.dailyPuzzleStats);
      }
      userNeedsSave = true;

      // Atomically claim first solver for this daily (per language assignment)
      const claimedFirst = await DailyPuzzle.findOneAndUpdate(
        { puzzleId, firstSolverId: null },
        { $set: { firstSolverId: user._id, firstSolvedAt: new Date() } },
        { new: true }
      );
      if (claimedFirst) {
        isFirstSolver = true;
        coinsAwarded += FIRST_DAILY_SOLVER_BONUS;
        user.coins += FIRST_DAILY_SOLVER_BONUS;
      }

      if (recordFastest) {
        const completionSeconds = Math.floor(completionTime);
        const fastest = user.dailyPuzzleStats.fastestSeconds;
        if (
          completionSeconds > 0 &&
          (fastest === null || fastest === undefined || completionSeconds < fastest)
        ) {
          user.dailyPuzzleStats.fastestSeconds = completionSeconds;
          userNeedsSave = true;
        }
      }

      if (userNeedsSave) {
        user.markModified('dailyPuzzleStats');
      }
    }

    if (userNeedsSave) {
      await user.save();
    }
    invalidateUserProgress(user._id);
    invalidateCommunity();

    let dailyResult = undefined;
    if (isTodaysDaily) {
      const bestForRank =
        typeof progress.bestTime === 'number' && progress.bestTime > 0
          ? progress.bestTime
          : Math.floor(completionTime);
      if (bestForRank > 0) {
        await maybeClaimOvernightFastest({
          puzzleId,
          userId: user._id,
          completionSeconds: bestForRank,
        });
        dailyResult = await buildDailyResult(puzzleId, bestForRank) ?? undefined;
      }
    }

    res.json({
      success: true,
      progress: {
        puzzleId: progress.puzzleId,
        isCompleted: progress.isCompleted,
        bestTime: progress.bestTime,
        completionTime
      },
      coinsAwarded,
      isFirstSolver,
      ...(dailyResult ? { dailyResult } : {}),
    });
  } catch (error) {
    console.error('Complete puzzle error:', error);
    res.status(500).json({ error: 'Failed to complete puzzle' });
  }
};

/**
 * DELETE /api/puzzles/:puzzleId/progress
 * Delete progress for a specific puzzle (reset functionality)
 */
export const deleteProgress = async (req: AuthRequest, res: Response) => {
  try {
    const { puzzleId } = req.params;

    const user = await User.findOne({ firebaseUid: req.user!.uid });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Verify the puzzle exists
    const puzzle = await Puzzle.findById(puzzleId);
    if (!puzzle) {
      return res.status(404).json({ error: 'Puzzle not found' });
    }

    const progress = await UserPuzzleProgress.findOne({
      userId: user._id,
      puzzleId
    });
    const wasPublic =
      progress?.isCompleted === true ||
      (typeof progress?.bestTime === 'number' && progress.bestTime > 0);

    const starterIds = await starterClueIdsForPuzzle(puzzle);
    if (progress && ((progress.hintsUsed ?? 0) > 0 || progress.dailyStatsCounted)) {
      progress.completedClueIds = starterIds;
      progress.completedCluesCount = starterIds.length;
      progress.isCompleted = false;
      progress.elapsedTime = 0;
      progress.bestTime = null;
      progress.lastPlayedAt = new Date();
      await progress.save();
    } else if (progress) {
      await progress.deleteOne();
    }
    invalidateUserProgress(user._id);
    if (wasPublic) invalidateCommunity();

    res.json({ success: true });
  } catch (error) {
    console.error('Delete progress error:', error);
    res.status(500).json({ error: 'Failed to delete progress' });
  }
};

/**
 * POST /api/puzzles/:puzzleId/hints
 * Buy one letter (5) or word (25) hint.
 * Today's daily allows a capped number of purchases; coins and hintsUsed commit together.
 * An active Pro subscription raises that cap.
 */
export const purchaseHint = async (req: AuthRequest, res: Response) => {
  try {
    const { puzzleId } = req.params;
    const cost = dailyHintCost(req.body?.type);

    if (cost == null) {
      return res.status(400).json({ error: 'Invalid hint type' });
    }

    if (!mongoose.Types.ObjectId.isValid(puzzleId)) {
      return res.status(404).json({ error: 'Puzzle not found' });
    }

    const outcome = await purchasePuzzleHint({
      firebaseUid: req.user!.uid,
      puzzleId,
      cost
    });

    return res.status(outcome.status).json(outcome.body);
  } catch (error) {
    console.error('Purchase hint error:', error);
    return res.status(500).json({ error: 'Failed to purchase hint' });
  }
};