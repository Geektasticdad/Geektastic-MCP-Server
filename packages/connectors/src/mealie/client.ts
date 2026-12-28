import type { ConnectorConfig } from "../types.js";
import { UpstreamNetworkError, upstreamJson } from "../http.js";

export interface MealieConfig {
  /** Origin of the Mealie instance, e.g. https://recipes.example.com (no path). */
  baseUrl: string;
  /** Long-lived API token from the user's profile (/user/profile/api-tokens). */
  apiKey: string;
}

export function parseConfig(cfg: ConnectorConfig): MealieConfig {
  const baseUrl = String(cfg.baseUrl ?? "").replace(/\/+$/, "");
  const apiKey = String(cfg.apiKey ?? "");
  if (!baseUrl || !apiKey) {
    throw new Error("Mealie connection is missing baseUrl or apiKey");
  }
  return { baseUrl, apiKey };
}

export type MlRecord = Record<string, unknown>;

export interface MlPage<T = MlRecord> {
  page: number;
  per_page: number;
  total: number;
  total_pages: number;
  items: T[];
}

export interface MlOrganizer extends MlRecord {
  id: string;
  name: string;
  slug: string;
  recipeCount?: number;
}

/** A food or unit. `id` is missing when the parser found no match in Mealie. */
export interface MlFoodOrUnit extends MlRecord {
  id?: string | null;
  name: string;
}

export interface MlIngredient extends MlRecord {
  quantity?: number | null;
  unit?: MlFoodOrUnit | null;
  food?: MlFoodOrUnit | null;
  note?: string | null;
  display?: string;
  title?: string | null;
  originalText?: string | null;
}

export interface MlStep extends MlRecord {
  title?: string | null;
  summary?: string | null;
  text: string;
}

export interface MlRecipe extends MlRecord {
  id: string;
  name: string;
  slug: string;
  recipeIngredient?: MlIngredient[];
  recipeInstructions?: MlStep[];
  nutrition?: MlRecord | null;
}

export interface MlPlanEntry extends MlRecord {
  id: number;
  recipe?: MlRecord | null;
}

export interface MlShoppingItem extends MlRecord {
  id: string;
  shoppingListId: string;
}

export interface MlItemChanges {
  createdItems: MlShoppingItem[];
  updatedItems: MlShoppingItem[];
  deletedItems: MlShoppingItem[];
}

export type OrganizerType = "categories" | "tags" | "tools";

/** Importing makes Mealie fetch and scrape another site (and its photo), so it gets longer than other calls. */
const IMPORT_TIMEOUT_MS = 90_000;

/**
 * Client for Mealie's JSON API (its own docs are at <instance>/docs; written
 * against v3.33.0). Routes live under `/api/` on the instance's root origin.
 * Auth is a long-lived Bearer token that acts as the user who created it;
 * Mealie has no read-only tokens. Request and response bodies are camelCase,
 * except the pagination envelope (`per_page`, `total_pages`).
 */
export class MealieClient {
  constructor(private readonly cfg: MealieConfig) {}

  private request<T>(path: string, init?: RequestInit): Promise<T> {
    return upstreamJson<T>(
      "Mealie",
      `${this.cfg.baseUrl}/api${path}`,
      {
        ...init,
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: `Bearer ${this.cfg.apiKey}`,
          ...(init?.headers ?? {}),
        },
      },
      (_status, body, text, statusText) => errorDetail(body) || text.slice(0, 500) || statusText,
    );
  }

  private get<T>(path: string, params: Record<string, unknown> = {}): Promise<T> {
    return this.request<T>(`${path}${buildQuery(params)}`);
  }

  private send<T>(method: "POST" | "PUT" | "PATCH", path: string, body: unknown): Promise<T> {
    return this.request<T>(path, { method, body: JSON.stringify(body) });
  }

  // --- Account -----------------------------------------------------------------

  about(): Promise<MlRecord> {
    return this.get("/app/about");
  }

  me(): Promise<MlRecord> {
    return this.get("/users/self");
  }

  // --- Recipes -----------------------------------------------------------------

  searchRecipes(params: Record<string, unknown>): Promise<MlPage> {
    return this.get("/recipes", params);
  }

  /** `recipe` is a slug or an id. */
  getRecipe(recipe: string): Promise<MlRecipe> {
    return this.get(`/recipes/${encodeURIComponent(recipe)}`);
  }

  /** Creates an empty recipe and returns its slug; fill it in with `patchRecipe`. */
  createRecipe(name: string): Promise<string> {
    return this.send("POST", "/recipes", { name });
  }

  /** Changes only the top-level fields sent, but each list (ingredients, steps, tags...) is replaced whole. */
  patchRecipe(recipe: string, changes: MlRecord): Promise<MlRecipe> {
    return this.send("PATCH", `/recipes/${encodeURIComponent(recipe)}`, changes);
  }

  /** Returns the new recipe's slug. */
  async importRecipe(url: string, includeTags: boolean, includeCategories: boolean): Promise<string> {
    try {
      return await this.request("/recipes/create/url", {
        method: "POST",
        body: JSON.stringify({ url, includeTags, includeCategories }),
        signal: AbortSignal.timeout(IMPORT_TIMEOUT_MS),
      });
    } catch (err) {
      if (err instanceof UpstreamNetworkError && err.code === "TIMEOUT") {
        throw new Error(
          `Mealie didn't finish the import within ${IMPORT_TIMEOUT_MS / 1000}s. It may still finish: search for the recipe before trying again.`,
        );
      }
      throw err;
    }
  }

  parseIngredients(ingredients: string[]): Promise<{ ingredient: MlIngredient }[]> {
    return this.send("POST", "/parser/ingredients", { parser: "nlp", ingredients });
  }

  // --- Lookups -----------------------------------------------------------------

  listOrganizers(type: OrganizerType, params: Record<string, unknown>): Promise<MlPage<MlOrganizer>> {
    return this.get(`/organizers/${type}`, params);
  }

  createOrganizer(type: OrganizerType, name: string): Promise<MlOrganizer> {
    return this.send("POST", `/organizers/${type}`, { name });
  }

  listFoods(params: Record<string, unknown>): Promise<MlPage<MlFoodOrUnit>> {
    return this.get("/foods", params);
  }

  createFood(name: string): Promise<MlFoodOrUnit> {
    return this.send("POST", "/foods", { name });
  }

  listUnits(params: Record<string, unknown>): Promise<MlPage<MlFoodOrUnit>> {
    return this.get("/units", params);
  }

  listCookbooks(): Promise<MlPage> {
    return this.get("/households/cookbooks", { perPage: -1 });
  }

  // --- Meal plans --------------------------------------------------------------

  /** Entries for the server's current date, in Mealie's own time zone. */
  mealsToday(): Promise<MlPlanEntry[]> {
    return this.get("/households/mealplans/today");
  }

  listMealPlan(startDate?: string, endDate?: string): Promise<MlPage<MlPlanEntry>> {
    return this.get("/households/mealplans", {
      start_date: startDate,
      end_date: endDate,
      include_week_entries: true,
      perPage: -1,
    });
  }

  getPlanEntry(id: number): Promise<MlPlanEntry> {
    return this.get(`/households/mealplans/${id}`);
  }

  createPlanEntry(entry: MlRecord): Promise<MlPlanEntry> {
    return this.send("POST", "/households/mealplans", entry);
  }

  /** A full replacement: send every field the entry should keep. */
  updatePlanEntry(id: number, entry: MlRecord): Promise<MlPlanEntry> {
    return this.send("PUT", `/households/mealplans/${id}`, entry);
  }

  deletePlanEntry(id: number): Promise<MlPlanEntry> {
    return this.request(`/households/mealplans/${id}`, { method: "DELETE" });
  }

  // --- Shopping lists ------------------------------------------------------------

  listShoppingLists(): Promise<MlPage> {
    return this.get("/households/shopping/lists", { perPage: -1 });
  }

  getShoppingList(id: string): Promise<MlRecord> {
    return this.get(`/households/shopping/lists/${id}`);
  }

  createShoppingList(name: string): Promise<MlRecord> {
    return this.send("POST", "/households/shopping/lists", { name });
  }

  addRecipesToShoppingList(
    id: string,
    recipes: { recipeId: string; recipeIncrementQuantity: number }[],
  ): Promise<MlRecord> {
    return this.send("POST", `/households/shopping/lists/${id}/recipe`, recipes);
  }

  /** Items by id. The ids go into a query filter, so callers must have checked they are UUIDs. */
  getShoppingItems(ids: string[]): Promise<MlPage<MlShoppingItem>> {
    const list = ids.map((id) => `"${id}"`).join(", ");
    return this.get("/households/shopping/items", { queryFilter: `id IN [${list}]`, perPage: -1 });
  }

  createShoppingItems(items: MlRecord[]): Promise<MlItemChanges> {
    return this.send("POST", "/households/shopping/items/create-bulk", items);
  }

  /** Full replacements: send every field each item should keep. */
  updateShoppingItems(items: MlRecord[]): Promise<MlItemChanges> {
    return this.send("PUT", "/households/shopping/items", items);
  }
}

/** Mealie errors are `{detail}`: a string, `{message, exception}`, or a list of validation errors. */
function errorDetail(body: unknown): string {
  const detail = body && typeof body === "object" ? (body as { detail?: unknown }).detail : undefined;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((d: { loc?: unknown[]; msg?: string }) => `${(d.loc ?? []).join(".")}: ${d.msg ?? "invalid"}`)
      .join("; ")
      .slice(0, 500);
  }
  if (detail && typeof detail === "object") {
    const { message, exception } = detail as { message?: string; exception?: string | null };
    return [message, exception].filter(Boolean).join(": ").slice(0, 500);
  }
  return "";
}

/** Arrays become repeated keys (`tags=a&tags=b`), which is how Mealie reads list parameters. */
function buildQuery(params: Record<string, unknown>): string {
  const usp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    if (Array.isArray(value)) value.forEach((v) => usp.append(key, String(v)));
    else usp.set(key, String(value));
  }
  const qs = usp.toString();
  return qs ? `?${qs}` : "";
}
