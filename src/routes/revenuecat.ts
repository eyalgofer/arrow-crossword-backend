import { Router, Request, Response } from 'express';
import { applyRevenueCatEvent, isRevenueCatWebhookAuthorized } from '../services/subscription';

const router = Router();

/**
 * RevenueCat webhook. Set the dashboard authorization header to
 * REVENUECAT_WEBHOOK_AUTHORIZATION. Extra daily hints also need
 * REVENUECAT_SECRET_API_KEY so the app can confirm a purchase immediately.
 */
router.post('/webhook', async (req: Request, res: Response) => {
  if (!isRevenueCatWebhookAuthorized(req.header('authorization'))) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const event = req.body?.event;
    if (event && typeof event === 'object') {
      await applyRevenueCatEvent(event);
    }
    return res.json({ ok: true });
  } catch (error) {
    console.error('RevenueCat webhook error:', error);
    return res.status(500).json({ error: 'Webhook failed' });
  }
});

export default router;
