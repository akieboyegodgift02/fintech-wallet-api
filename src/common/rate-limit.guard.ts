import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

export interface RateLimitOptions {
  limit: number;
  ttl: number;
}

const RATE_LIMIT_KEY = 'rate_limit_options';
const DEFAULT_RATE_LIMIT: RateLimitOptions = { limit: 10, ttl: 60_000 };

/**
 * Sets a per-route rate limit override (requests allowed per `ttl` ms window).
 */
export const RateLimit = (options: RateLimitOptions) =>
  SetMetadata(RATE_LIMIT_KEY, options);

interface Bucket {
  count: number;
  resetAt: number;
}

/**
 * Lightweight native-ESM fixed-window rate limiter guard.
 * Note: In serverless / multi-instance deployments, each instance maintains its
 * own in-memory window; use a shared store (e.g. Redis) for global limits.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly buckets = new Map<string, Bucket>();

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const request = http.getRequest<{
      ip?: string;
      headers?: Record<string, string | string[] | undefined>;
      method?: string;
      route?: { path?: string };
      path?: string;
    }>();
    const response = http.getResponse<{
      setHeader?: (name: string, value: string | number) => void;
    }>();

    const options =
      this.reflector.getAllAndOverride<RateLimitOptions>(RATE_LIMIT_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? DEFAULT_RATE_LIMIT;

    const forwardedFor = request.headers?.['x-forwarded-for'];
    const clientIp =
      (Array.isArray(forwardedFor)
        ? forwardedFor[0]
        : forwardedFor?.split(',')[0]?.trim()) ||
      request.ip ||
      'unknown';

    const routeKey = `${request.method ?? 'ANY'}:${request.route?.path ?? request.path ?? 'unknown'}`;
    const key = `${clientIp}:${routeKey}`;
    const now = Date.now();

    // Opportunistic cleanup to keep the in-memory map bounded.
    if (this.buckets.size > 1000) {
      for (const [k, v] of this.buckets) {
        if (v.resetAt <= now) {
          this.buckets.delete(k);
        }
      }
    }

    const existing = this.buckets.get(key);
    const bucket =
      !existing || existing.resetAt <= now
        ? { count: 0, resetAt: now + options.ttl }
        : existing;

    bucket.count += 1;
    this.buckets.set(key, bucket);

    if (bucket.count > options.limit) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((bucket.resetAt - now) / 1000),
      );
      response?.setHeader?.('Retry-After', retryAfterSeconds);
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          message: 'Too many requests. Please try again later.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return true;
  }
}
