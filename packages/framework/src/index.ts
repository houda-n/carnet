// API publique du framework : l'application n'importe que ce qui est exporté ici.
export { Kernel } from './kernel/Kernel.ts';
export { validateConfig, ConfigError, type FrameworkConfig, type Env } from './config/config.ts';
export { HttpError, toErrorResponse, type ErrorBody, type ErrorResponse } from './http/errors.ts';
export type {
  Context,
  Controller,
  Middleware,
  MiddlewareContext,
  Next,
  ParamNames,
  ResolvedRoute,
  RouteParams,
  UrlParams,
} from './http/context.ts';
export { runPipeline, PipelineError } from './http/pipeline.ts';
export {
  HttpResponse,
  json,
  text,
  html,
  xml,
  stream,
  respond,
  jsonSerializer,
  eventStream,
  formatEvent,
  toResponse,
  type ResponseBody,
  type Serializer,
  type ServerEvent,
} from './http/response.ts';
export { RequestState, stateKey, type StateKey } from './http/state.ts';
export { Route, PendingRoute, type GroupOptions } from './routing/Route.ts';
export { RoutingError } from './routing/pattern.ts';
export type { HttpMethod } from './routing/Router.ts';
export { hashPassword, verifyPassword } from './auth/password.ts';
export { createToken, verifyToken, type TokenPayload } from './auth/token.ts';
export { resolveInside } from './files/safe-path.ts';
export { serveFile } from './files/serve.ts';
export { jsonBody, requestBody, type BodyOptions } from './middlewares/body.ts';
export { logger, type LoggerOptions } from './middlewares/logger.ts';
export { cors, type CorsOptions } from './middlewares/cors.ts';
export { rateLimit, type RateLimit, type RateLimitOptions } from './middlewares/rate-limit.ts';
export { compression, compressedSizes, type CompressionOptions } from './middlewares/compression.ts';
export { metrics, type Metrics, type MetricsSnapshot } from './middlewares/metrics.ts';
export { auth, requireRole, currentUser } from './auth/middleware.ts';
export { escapeHtml } from './http/escape.ts';
export { clientIp } from './http/client-ip.ts';
export * from './validation/index.ts';
export * from './database/index.ts';
export { saveUpload, saveFormUpload, type UploadOptions, type UploadedFile } from './files/upload.ts';