import { type User, type InsertUser } from "@shared/schema";
import { randomUUID } from "crypto";
import { MongoClient } from "mongodb";

export interface StoredUser extends User {
  providerId?: string;
  displayName?: string;
  email?: string;
}

export type PublicUser = Omit<StoredUser, "password">;

export function sanitizeUser(user: StoredUser): PublicUser {
  const { password: _password, ...safe } = user;
  return {
    ...safe,
    displayName: user.displayName || user.username || "User",
  };
}

// storage interface
export interface IStorage {
  getUser(id: string): Promise<StoredUser | undefined>;
  getUserByUsername(username: string): Promise<StoredUser | undefined>;
  getUserByProviderId(providerId: string): Promise<StoredUser | undefined>;
  getUserByEmail(email: string): Promise<StoredUser | undefined>;
  createUser(user: InsertUser & Partial<Pick<StoredUser, "providerId" | "displayName" | "email">>): Promise<StoredUser>;
  updateUser(id: string, updates: Partial<Omit<StoredUser, "id">>): Promise<StoredUser | undefined>;
}

// in-memory fallback (keeps previous behaviour)
class MemStorage implements IStorage {
  private users: Map<string, StoredUser>;

  constructor() {
    this.users = new Map();
  }

  async getUser(id: string): Promise<StoredUser | undefined> {
    return this.users.get(id);
  }

  async getUserByUsername(username: string): Promise<StoredUser | undefined> {
    return Array.from(this.users.values()).find((user) => user.username === username);
  }

  async getUserByProviderId(providerId: string): Promise<StoredUser | undefined> {
    return Array.from(this.users.values()).find((user) => user.providerId === providerId);
  }

  async getUserByEmail(email: string): Promise<StoredUser | undefined> {
    return Array.from(this.users.values()).find((user) => user.email === email);
  }

  async createUser(
    insertUser: InsertUser & Partial<Pick<StoredUser, "providerId" | "displayName" | "email">>,
  ): Promise<StoredUser> {
    const id = randomUUID();
    const user: StoredUser = { ...insertUser, id };
    this.users.set(id, user);
    return user;
  }

  async updateUser(id: string, updates: Partial<Omit<StoredUser, "id">>): Promise<StoredUser | undefined> {
    const user = this.users.get(id);
    if (!user) return undefined;
    const { id: _ignored, ...safeUpdates } = updates as Partial<StoredUser>;
    const updated: StoredUser = { ...user, ...safeUpdates, id };
    this.users.set(id, updated);
    return updated;
  }
}

// MongoDB-backed storage
class MongoStorage implements IStorage {
  private client: MongoClient;
  private ready: Promise<void> | null = null;
  private dbName: string;

  constructor(uri: string, dbName?: string) {
    this.client = new MongoClient(uri);
    this.dbName = dbName || this.extractDbNameFromUri(uri) || "expense_tracker";
  }

  private async ensureConnected(): Promise<void> {
    if (!this.ready) {
      this.ready = this.client
        .connect()
        .then(() => undefined)
        .catch((err) => {
          this.ready = null;
          console.error("[MongoStorage] Connection failed:", err);
          throw err;
        });
    }
    return this.ready;
  }

  private extractDbNameFromUri(uri: string) {
    try {
      const sanitizedUri = uri.replace(/mongodb\+srv:\/\//, "https://");
      const u = new URL(sanitizedUri);
      return u.pathname && u.pathname !== "/" ? u.pathname.slice(1) : undefined;
    } catch {
      console.warn("Invalid MongoDB URI provided.");
      return undefined;
    }
  }

  private collection() {
    return this.client.db(this.dbName).collection<StoredUser>("users");
  }

  async getUser(id: string): Promise<StoredUser | undefined> {
    await this.ensureConnected();
    const doc = await this.collection().findOne({ id });
    return doc ? (doc as unknown as StoredUser) : undefined;
  }

  async getUserByUsername(username: string): Promise<StoredUser | undefined> {
    await this.ensureConnected();
    const doc = await this.collection().findOne({ username });
    return doc ? (doc as unknown as StoredUser) : undefined;
  }

  async getUserByProviderId(providerId: string): Promise<StoredUser | undefined> {
    await this.ensureConnected();
    const doc = await this.collection().findOne({ providerId });
    return doc ? (doc as unknown as StoredUser) : undefined;
  }

  async getUserByEmail(email: string): Promise<StoredUser | undefined> {
    await this.ensureConnected();
    const doc = await this.collection().findOne({ email });
    return doc ? (doc as unknown as StoredUser) : undefined;
  }

  async createUser(
    insertUser: InsertUser & Partial<Pick<StoredUser, "providerId" | "displayName" | "email">>,
  ): Promise<StoredUser> {
    await this.ensureConnected();
    const id = randomUUID();
    const user: StoredUser = { ...insertUser, id };
    await this.collection().insertOne(user);
    return user;
  }

  async updateUser(id: string, updates: Partial<Omit<StoredUser, "id">>): Promise<StoredUser | undefined> {
    await this.ensureConnected();
    const { id: _ignored, ...safeUpdates } = updates as Partial<StoredUser>;
    const result = await this.collection().findOneAndUpdate(
      { id },
      { $set: safeUpdates },
      { returnDocument: "after" },
    );

    if (!result.value) {
      return undefined;
    }

    return result.value as unknown as StoredUser;
  }
}

// export storage: use MongoStorage when MONGODB_URI is provided, otherwise MemStorage
let storageImpl: IStorage;
if (process.env.MONGODB_URI) {
  try {
    storageImpl = new MongoStorage(process.env.MONGODB_URI, process.env.MONGODB_DBNAME);
    console.log("Using MongoDB storage");
  } catch (err) {
    console.warn("Failed to initialize MongoDB storage, falling back to in-memory storage", err);
    storageImpl = new MemStorage();
  }
} else {
  console.warn("MONGODB_URI not set — using in-memory storage. Set MONGODB_URI to use MongoDB Atlas.");
  storageImpl = new MemStorage();
}

export const storage = storageImpl;
