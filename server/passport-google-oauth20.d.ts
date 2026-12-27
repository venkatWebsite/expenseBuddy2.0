declare module "passport-google-oauth20" {
  import type { Strategy as PassportStrategy } from "passport";

  export interface GoogleProfileEmail {
    value: string;
    verified?: boolean;
  }

  export interface GoogleProfile {
    id: string;
    displayName?: string;
    emails?: GoogleProfileEmail[];
    provider: string;
  }

  export interface StrategyOptions {
    clientID: string;
    clientSecret: string;
    callbackURL: string;
    scope?: string[];
  }

  export type VerifyCallback = (
    err?: Error | null | unknown,
    user?: Express.User | false,
    info?: object,
  ) => void;

  export type VerifyFunction = (
    accessToken: string,
    refreshToken: string,
    profile: GoogleProfile,
    done: VerifyCallback,
  ) => void;

  export class Strategy implements PassportStrategy {
    name?: string;
    constructor(options: StrategyOptions, verify: VerifyFunction);
    authenticate(req: unknown, options?: unknown): void;
  }
}
