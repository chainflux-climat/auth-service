import express, { Response as ExResponse, Request as ExRequest } from "express";
import mongoose from "mongoose";
import dotenv from "dotenv";
import path from "path";
import bodyParser from "body-parser";
import onFinished from "on-finished";
import swaggerUi from "swagger-ui-express";
const cors = require('cors');
import logger from './logger/logger';
import { Logger } from "../interfaces/utils/Logger";
import * as client from 'prom-client';
import helmet from "helmet";
import { credentialLimiter, otpResendLimiter, generalLimiter } from "./rateLimit";
dotenv.config({
  path: path.resolve(__dirname, `../env/${process.env.ENVIRONMENT}.env`)
});

// Create Express server
const router = express();
router.disable("x-powered-by");
router.set('etag', false)

// How many reverse proxies sit in front of this process. Rate limiting counts
// per client IP, and express only reads X-Forwarded-For when it is told how
// far to trust it — so this number is what decides whether the limiter works
// at all:
//   0 (default, local)  — req.ip is the socket peer. Correct with no proxy.
//   1 (Railway, and any single edge) — the last XFF hop is the real client.
//   too low in production  — every request shares one bucket and the whole
//                            service locks out after 10 failed logins.
//   too high / `true`      — the client picks its own XFF and the limiter is
//                            bypassed entirely by anyone who reads this file.
// It is an env var rather than a constant because the right answer is a
// property of the deployment, not of the code.
router.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS || 0));
// Express configuration
router.set("port", process.env.PORT || 3001);
router.set("env", process.env.ENVIRONMENT || "dev");
router.use(bodyParser.json());
router.use(bodyParser.urlencoded({ extended: true }));
router.use(helmet());
router.use(cors({
  // Allowed origins come from CORS_ORIGINS (comma-separated) when set, falling
  // back to the historical hardcoded list. Hardcoding meant every new
  // environment needed a code change and a redeploy to be reachable at all,
  // which is why the production domain was never in the list.
  origin: (process.env.CORS_ORIGINS || "https://shine-uat.nseindia.com,https://nse-dev.shinetrace.space,http://localhost:3000,http://localhost:3700")
    .split(",").map((o) => o.trim()).filter(Boolean)
}));

// Create a Registry which registers the metrics
const register = new client.Registry()

// Add a default label which is added to all metrics
register.setDefaultLabels({
  app: 'auth-service'
})

// Enable the collection of default metrics
client.collectDefaultMetrics({ register })

router.get("/", function (req, res, next) {
  logger.debug("route, new request path " + req.path);
  return res.status(200).json({ status: "auth server is Working!" });
});

router.get("/healthz", function (req, res, next) {
  logger.debug("route, new request path " + req.path);
  return res.status(200).json({ status: "auth server is health is good Working!" });
});

router.get("/livez", function (req, res, next) {
  logger.debug("route, new request path " + req.path);
  return res.status(200).json({ status: "auth server livez!" });
});

router.get("/readyz", function (req, res, next) {
  logger.debug("route, new request path " + req.path);
  // readyState 1 === connected. Report NOT ready without a live DB so k8s
  // keeps traffic away instead of routing it into guaranteed 500s.
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({ status: "not ready: database unavailable" });
  }
  return res.status(200).json({ status: "ready" });
});

router.use("/docs", swaggerUi.serve, async (_req: ExRequest, res: ExResponse) => {
  return res.send(
    swaggerUi.generateHTML(await import("../../api/dist/swagger.json"))
  );
});

// Rate limiting. Mounted after the health probes on purpose: an orchestrator
// polling /readyz must never be throttled into reporting the service dead.
// Specific limiters first — express runs the first match, so the general
// limiter below would otherwise swallow the credential paths.
router.use("/api/v1/auth/resend-otp", otpResendLimiter);
router.use("/api/v1/auth/login", credentialLimiter);
router.use("/api/v1/auth/verify-otp", credentialLimiter);
router.use("/api/v1/auth/verifyUser", credentialLimiter);
router.use(generalLimiter);

router.use(async function (req, res: any, next) {
  const oldWrite = res.write;
  const oldEnd = res.end;

  const chunks: Uint8Array[] | Buffer[] = [];

  res.write = (...restArgs: any) => {
    chunks.push(Buffer.from(restArgs[0]));
    oldWrite.apply(res, restArgs);
  };
  res.setHeader("X-XSS-Protection", "1; mode=block");
  res.setHeader('Cache-control', `no-store, must-revalidate`)
  res.setHeader('Pragma', `no-cache`)
  res.setHeader('Expires', Date.now())
  res.end = (...restArgs: any) => {
    if (restArgs[0]) {
      chunks.push(Buffer.from(restArgs[0]));
    }
    const body = Buffer.concat(chunks).toString('utf8');

    oldEnd.apply(res, restArgs);
  };

  next();
});

export default router;
