import mongoose, { Schema, Document } from 'mongoose';
import { AdGrantPurpose } from '../constants/adGrants';

export interface IAdCoinGrant extends Document {
  userId: mongoose.Types.ObjectId;
  purpose: AdGrantPurpose;
  amount: number;
  /** Israel date (YYYY-MM-DD) used for the daily cap. */
  dayKey: string;
  createdAt: Date;
  updatedAt: Date;
}

const adCoinGrantSchema = new Schema<IAdCoinGrant>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    purpose: {
      type: String,
      enum: ['hint', 'hive', 'stake'],
      required: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 1,
    },
    dayKey: {
      type: String,
      required: true,
    },
  },
  { timestamps: true }
);

adCoinGrantSchema.index({ userId: 1, purpose: 1, dayKey: 1 });

export const AdCoinGrant = mongoose.model<IAdCoinGrant>('AdCoinGrant', adCoinGrantSchema);
