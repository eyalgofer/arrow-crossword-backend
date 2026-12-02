import mongoose, { Schema, Document } from 'mongoose';
import { DailyPuzzleStats, UserStats } from '../types';

export type DevicePlatform = 'ios' | 'android';

export interface IUser extends Document {
  firebaseUid: string;
  email: string;
  /** Chosen nickname. Null/missing for new users until they pick one. */
  displayName?: string | null;
  /** Lowercased unique key; only set when the user chooses a nickname. */
  displayNameKey?: string | null;
  photoURL?: string;
  /** Last known app platform from sign-in (`ios` / `android`). */
  device?: DevicePlatform | null;
  /** Anonymous device account with no personal information. */
  isGuest: boolean;
  coins: number;
  /** Active Pro subscription until this instant. Null when the player is not subscribed. */
  proUntil?: Date | null;
  stats: UserStats;
  dailyPuzzleStats: DailyPuzzleStats;
  preferences: {
    soundEnabled: boolean;
    vibrationEnabled: boolean;
    narrationEnabled: boolean;
  };
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>({
  firebaseUid: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  email: {
    type: String,
    required: true,
    unique: true
  },
  displayName: {
    type: String,
    default: null
  },
  displayNameKey: {
    type: String
  },
  photoURL: {
    type: String
  },
  device: {
    type: String,
    enum: ['ios', 'android'],
    default: null
  },
  isGuest: {
    type: Boolean,
    default: false,
    index: true
  },
  coins: {
    type: Number,
    default: 60
  },
  proUntil: {
    type: Date,
    default: null
  },
  stats: {
    totalGames: { type: Number, default: 0 },
    gamesWon: { type: Number, default: 0 },
    gamesLost: { type: Number, default: 0 },
    totalTime: { type: Number, default: 0 },
    averageTime: { type: Number, default: 0 },
    fastestTime: { type: Number, default: 0 }
  },
  dailyPuzzleStats: {
    solvedCount: { type: Number, default: 0 },
    fastestSeconds: { type: Number, default: null },
    currentStreak: { type: Number, default: 0 },
    lastSolvedDate: { type: String, default: null }
  },
  preferences: {
    soundEnabled: { type: Boolean, default: true },
    vibrationEnabled: { type: Boolean, default: true },
    narrationEnabled: { type: Boolean, default: false }  
  }
}, {
  timestamps: true
});

userSchema.index({ coins: -1 });
// Sparse so existing accounts with no chosen nickname (and duplicate Google names) are left alone.
userSchema.index({ displayNameKey: 1 }, { unique: true, sparse: true });

export const User = mongoose.model<IUser>('User', userSchema);