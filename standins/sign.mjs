// Stripe signs a message like this: the time, a dot and the exact body, with HMAC SHA 256 and the message secret.
import { createHmac } from 'node:crypto';
export const sign = (secret, body, t = Math.floor(Date.now() / 1000)) => `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;
