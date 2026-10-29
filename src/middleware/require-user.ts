import type { RequestHandler } from "express";
import { HttpError } from "../lib/http-error.js";

// Runs before protected routes: works out who is calling and hands it to the route.
// Temporary: reads a header. When real login arrives, only this function changes;
// the routes that use it stay the same.
export const requireUser: RequestHandler = (req, res, next) => {
  const userId = req.header("x-user-id");
  if (!userId) throw HttpError.unauthorized();

  // res.locals is a per-request bag for passing data from middleware to routes.
  res.locals.userId = userId;
  next();
};