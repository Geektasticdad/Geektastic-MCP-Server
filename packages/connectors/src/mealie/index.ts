import { z } from "zod";
import type { AppConnector, ConnectorConfig, HealthCheckResult, ToolDefinition } from "../types.js";
import {
  MealieClient,
  parseConfig,
  type MlFoodOrUnit,
  type MlIngredient,
  type MlItemChanges,
  type MlOrganizer,
  type MlPage,
  type MlPlanEntry,
  type MlRecipe,
  type MlRecord,
  type MlShoppingItem,
  type MlStep,
  type OrganizerType,
} from "./client.js";

/**
 * Connector for Mealie (recipes, meal plans, shopping lists), written against
 * its v3.33.0 API. Mealie returns very large records (every ingredient
 * carries its whole food and unit), so the tools return trimmed views and
 * accept plain text: ingredient lines are run through Mealie's own parser and
 * linked to its foods and units where they match.
 *
 * Mealie tokens have no read-only scope and act as the user who created
 * them. There is deliberately no tool to delete a recipe, or to reach
 * Mealie's admin, user or backup endpoints.
 */

const configSchema = z.object({
  baseUrl: z.string().url().describe("Root origin of the Mealie instance, e.g. https://recipes.example.com (no /api suffix)"),
  apiKey: z.string().min(1).describe("Long-lived API token from Mealie -> your profile -> API Tokens"),
});

const uuid = z.string().uuid();
const page = z.coerce.number().int().positive().optional().describe("1-based page number (default 1).");
const perPage = z.coerce.number().int().min(1).max(100).default(25).describe("Results per page, 1-100 (default 25).");
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");
const recipeRef = z.string().min(1).describe("Recipe slug or id, from ml_search_recipes.");
const names = z.array(z.string().min(1));
const minutes = z.coerce.number().int().min(0).nullable().optional();

const entryType = z.enum(["breakfast", "lunch", "dinner", "side", "snack", "drink", "dessert"]);

const parse = z
  .boolean()
  .default(true)
  .describe(
    "true (default): Mealie splits each line into quantity, unit and food when it knows the food, which lets it " +
      "scale and combine them. false: keep every line exactly as typed.",
  );

const line = (what: string) =>
  z.union([
    z.string().min(1),
    z.object({
      text: z.string().min(1),
      section: z.string().optional().describe(`Heading shown above this ${what}, e.g. "For the sauce".`),
    }),
  ]);

const recipeFields = z.object({
  description: z.string().optional(),
  servings: z.coerce.number().min(0).optional(),
  yield_text: z.string().nullable().optional().describe('What it makes when that isn\'t servings, e.g. "2 loaves".'),
  prep_minutes: minutes,
  cook_minutes: minutes,
  total_minutes: minutes,
  source_url: z.string().url().nullable().optional().describe("Where the recipe came from."),
  ingredients: z
    .array(line("ingredient"))
    .optional()
    .describe('In order, one per line as in a cookbook, e.g. "2 cups flour, sifted". Replaces the whole list.'),
  instructions: z.array(line("step")).optional().describe("The steps in order, without numbers. Replaces the whole list."),
  notes: z
    .array(z.object({ title: z.string().default(""), text: z.string() }))
    .optional()
    .describe("Replaces all notes."),
  nutrition: z
    .object({
      calories: z.string(),
      carbohydrateContent: z.string(),
      cholesterolContent: z.string(),
      fatContent: z.string(),
      fiberContent: z.string(),
      proteinContent: z.string(),
      saturatedFatContent: z.string(),
      sodiumContent: z.string(),
      sugarContent: z.string(),
      transFatContent: z.string(),
      unsaturatedFatContent: z.string(),
    })
    .partial()
    .optional()
    .describe("Per serving, numbers as text. Only the values sent change."),
  categories: names.optional().describe("Names of existing categories. Replaces all of the recipe's categories."),
  tags: names.optional().describe("Names of existing tags. Replaces all of the recipe's tags."),
  tools: names.optional().describe("Names of existing kitchen tools. Replaces all of the recipe's tools."),
  parse_ingredients: parse,
  create_missing_foods: z
    .boolean()
    .default(false)
    .describe("true: add foods Mealie doesn't know to its food list. Default false: those lines stay as plain text."),
});
type RecipeFields = z.infer<typeof recipeFields>;

// --- Results -------------------------------------------------------------------

function toResult(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
}

function toErrorResult(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return { content: [{ type: "text" as const, text: message }], isError: true };
}

/** Drops null, undefined, "" and empty lists, which make up much of a Mealie record. */
function compact(record: MlRecord): MlRecord {
  return Object.fromEntries(
    Object.entries(record).filter(
      ([, v]) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && v.length === 0),
    ),
  );
}

function pageOf<T>(result: MlPage<T>, view: (item: T) => unknown) {
  const { page: current, per_page, total, total_pages, items } = result;
  return { page: current, per_page, total, total_pages, items: items.map(view) };
}

const namesOf = (list: unknown) => ((list as { name: string }[] | undefined) ?? []).map((x) => x.name);

function recipeSummary(r: MlRecord): MlRecord {
  return compact({
    id: r.id,
    slug: r.slug,
    name: r.name,
    description: r.description,
    servings: r.recipeServings || undefined,
    yield_text: r.recipeYield,
    prep_time: r.prepTime,
    cook_time: r.performTime,
    total_time: r.totalTime,
    rating: r.rating,
    categories: namesOf(r.recipeCategory),
    tags: namesOf(r.tags),
  });
}

const ingredientText = (i: MlIngredient) => i.display || i.note || i.originalText || "";

function recipeDetail(r: MlRecipe): MlRecord {
  return compact({
    ...recipeSummary(r),
    tools: namesOf(r.tools),
    source_url: r.orgURL,
    // `linked` is false for plain-text lines, which Mealie can't scale or combine on a shopping list.
    ingredients: (r.recipeIngredient ?? []).map((i) =>
      compact({ section: i.title, text: ingredientText(i), linked: Boolean(i.food?.id) }),
    ),
    instructions: (r.recipeInstructions ?? []).map((s) => compact({ section: s.title, name: s.summary, text: s.text })),
    notes: ((r.notes as MlRecord[] | undefined) ?? []).map((n) => compact({ title: n.title, text: n.text })),
    nutrition: r.nutrition ? compact(r.nutrition) : undefined,
    date_added: r.dateAdded,
    updated_at: r.updatedAt,
  });
}

function planEntry(e: MlPlanEntry): MlRecord {
  return compact({
    id: e.id,
    date: e.date,
    end_date: e.endDate,
    type: e.entryType,
    title: e.title,
    text: e.text,
    scale: e.recipeScale,
    recipe: e.recipe ? { id: e.recipe.id, slug: e.recipe.slug, name: e.recipe.name } : undefined,
  });
}

function shoppingItem(i: MlRecord): MlRecord {
  return compact({
    id: i.id,
    text: ingredientText(i as MlIngredient),
    checked: i.checked,
    quantity: i.quantity,
    note: i.note,
    label: (i.label as { name?: string } | null | undefined)?.name,
  });
}

function shoppingList(list: MlRecord, includeChecked: boolean): MlRecord {
  const items = (list.listItems as MlRecord[] | undefined) ?? [];
  return compact({
    id: list.id,
    name: list.name,
    unchecked_count: items.filter((i) => !i.checked).length,
    checked_count: items.filter((i) => i.checked).length,
    recipes: ((list.recipeReferences as MlRecord[] | undefined) ?? []).map((ref) => ({
      name: (ref.recipe as { name?: string } | undefined)?.name,
      scale: ref.recipeQuantity,
    })),
    items: items.filter((i) => includeChecked || !i.checked).map(shoppingItem),
  });
}

function itemChanges(c: MlItemChanges): MlRecord {
  return {
    created: c.createdItems.map(shoppingItem),
    updated: c.updatedItems.map(shoppingItem),
    merged_away: c.deletedItems.map(shoppingItem),
  };
}

// --- Input helpers ---------------------------------------------------------------

/**
 * Finds organizers by name, slug or id. Mealie silently ignores a filter value it doesn't
 * know (and so returns every recipe), so an unknown name has to be an error here.
 */
async function resolveOrganizers(ml: MealieClient, type: OrganizerType, wanted: string[]): Promise<MlOrganizer[]> {
  if (wanted.length === 0) return [];
  const { items } = await ml.listOrganizers(type, { perPage: -1 });
  const missing: string[] = [];
  const found = new Map<string, MlOrganizer>();
  for (const name of wanted) {
    const key = name.trim().toLowerCase();
    const match = items.find((o) => o.name.toLowerCase() === key || o.slug === key || o.id === key);
    if (match) found.set(match.id, match);
    else missing.push(name);
  }
  if (missing.length > 0) {
    throw new Error(
      `Mealie has no ${type} named: ${missing.join(", ")}. See ml_list_organizers, or add one with ml_create_organizer.`,
    );
  }
  return [...found.values()];
}

async function resolveFoodIds(ml: MealieClient, foods: string[]): Promise<string[]> {
  return Promise.all(
    foods.map(async (name) => {
      const key = name.trim().toLowerCase();
      const { items } = await ml.listFoods({ search: name.trim(), perPage: 50 });
      const match = items.find((f) => f.name.toLowerCase() === key || String(f.pluralName ?? "").toLowerCase() === key);
      if (match?.id) return match.id;
      const near = items.slice(0, 8).map((f) => f.name);
      throw new Error(
        `Mealie has no food named "${name}".${near.length ? ` Similar: ${near.join(", ")}.` : ""} You can also use q, which searches ingredient text.`,
      );
    }),
  );
}

const asText = (text: string): MlIngredient => ({
  quantity: 0,
  unit: null,
  food: null,
  note: text,
  originalText: text,
});

/**
 * Turns text lines into Mealie ingredients. A line whose food or unit isn't in Mealie stays as
 * plain text, since Mealie can't save an ingredient that points at a food with no id.
 */
async function buildIngredients(ml: MealieClient, texts: string[], createFoods = false): Promise<MlIngredient[]> {
  if (texts.length === 0) return [];
  const parsed = await ml.parseIngredients(texts);
  const created = new Map<string, MlFoodOrUnit>();
  const out: MlIngredient[] = [];
  for (const [i, text] of texts.entries()) {
    const ing = parsed[i]?.ingredient;
    let food = ing?.food;
    if (!ing || !food || (ing.unit && !ing.unit.id)) {
      out.push(asText(text));
      continue;
    }
    if (!food.id && createFoods) {
      const key = food.name.toLowerCase();
      food = created.get(key) ?? (await ml.createFood(food.name));
      created.set(key, food);
    }
    out.push(
      food.id
        ? { quantity: ing.quantity ?? 0, unit: ing.unit ?? null, food, note: ing.note ?? "", originalText: text }
        : asText(text),
    );
  }
  return out;
}

const toLine = (l: string | { text: string; section?: string }) => (typeof l === "string" ? { text: l } : l);

/** Takes the first unused existing entry with this text, so unchanged lines keep their links and ids. */
function takeMatching<T>(pool: T[], textOf: (item: T) => string, text: string): T | undefined {
  const i = pool.findIndex((item) => textOf(item).trim() === text.trim());
  return i === -1 ? undefined : pool.splice(i, 1)[0];
}

async function ingredientsFor(
  ml: MealieClient,
  input: NonNullable<RecipeFields["ingredients"]>,
  opts: Pick<RecipeFields, "parse_ingredients" | "create_missing_foods">,
  existing: MlIngredient[] = [],
): Promise<MlIngredient[]> {
  const pool = [...existing];
  const lines = input.map(toLine).map((l) => ({ ...l, kept: takeMatching(pool, ingredientText, l.text) }));
  const fresh = lines.filter((l) => !l.kept).map((l) => l.text);
  const built = opts.parse_ingredients
    ? await buildIngredients(ml, fresh, opts.create_missing_foods)
    : fresh.map(asText);
  return lines.map((l) => ({ ...(l.kept ?? built.shift()!), title: l.section ?? null }));
}

function stepsFor(input: NonNullable<RecipeFields["instructions"]>, existing: MlStep[] = []): MlStep[] {
  const pool = [...existing];
  return input.map(toLine).map((l) => ({
    ...(takeMatching(pool, (s) => s.text, l.text) ?? { text: l.text, ingredientReferences: [] }),
    title: l.section ?? "",
  }));
}

/** Mealie stores each time twice, as text and as seconds; both are set so they can't disagree. */
function timeFields(field: "prepTime" | "performTime" | "totalTime", value: number | null | undefined): MlRecord {
  if (value === undefined) return {};
  if (value === null) return { [field]: null, [`${field}Seconds`]: null };
  const h = Math.floor(value / 60);
  const m = value % 60;
  const text = [h && `${h} hour${h === 1 ? "" : "s"}`, (m || !h) && `${m} minute${m === 1 ? "" : "s"}`]
    .filter(Boolean)
    .join(" ");
  return { [field]: text, [`${field}Seconds`]: value * 60 };
}

/** Builds the PATCH body, looking everything up first so a bad name fails before anything is saved. */
async function recipeChanges(ml: MealieClient, f: RecipeFields, current?: MlRecipe): Promise<MlRecord> {
  const [categories, tags, tools] = await Promise.all([
    f.categories && resolveOrganizers(ml, "categories", f.categories),
    f.tags && resolveOrganizers(ml, "tags", f.tags),
    f.tools && resolveOrganizers(ml, "tools", f.tools),
  ]);
  const body: MlRecord = {
    description: f.description,
    recipeServings: f.servings,
    recipeYield: f.yield_text,
    ...timeFields("prepTime", f.prep_minutes),
    ...timeFields("performTime", f.cook_minutes),
    ...timeFields("totalTime", f.total_minutes),
    orgURL: f.source_url,
    recipeIngredient: f.ingredients && (await ingredientsFor(ml, f.ingredients, f, current?.recipeIngredient)),
    recipeInstructions: f.instructions && stepsFor(f.instructions, current?.recipeInstructions),
    notes: f.notes,
    nutrition: f.nutrition && { ...(current?.nutrition ?? {}), ...f.nutrition },
    recipeCategory: categories,
    tags,
    tools,
  };
  return Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));
}

function client(cfg: ConnectorConfig): MealieClient {
  return new MealieClient(parseConfig(cfg));
}

function tool<S extends z.ZodType>(
  name: string,
  category: string,
  description: string,
  inputSchema: S,
  run: (input: z.infer<S>, ml: MealieClient) => Promise<unknown>,
  access?: ToolDefinition["access"],
): ToolDefinition {
  return {
    name,
    category,
    description,
    inputSchema,
    access,
    async handler(input, cfg) {
      try {
        const parsed = inputSchema.parse(input);
        return toResult(await run(parsed, client(cfg)));
      } catch (err) {
        return toErrorResult(err);
      }
    },
  };
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

const tools: ToolDefinition[] = [
  // --- Recipes -----------------------------------------------------------------
  tool(
    "ml_search_recipes",
    "Recipe",
    "Search Mealie's recipes. q searches names, descriptions and ingredient text; categories, tags, tools and foods " +
      "filter by name. With no filters it lists every recipe, newest first. Returns summaries: use ml_get_recipe " +
      "for ingredients and steps.",
    z.object({
      q: z.string().optional(),
      categories: names.optional(),
      tags: names.optional(),
      tools: names.optional().describe("Kitchen tools the recipe needs."),
      foods: names.optional().describe('Foods the recipe uses, e.g. ["chicken breast"]. Only finds linked ingredients.'),
      match: z.enum(["all", "any"]).default("all").describe("Whether a recipe needs all or any of the names in each filter."),
      cookbook: z.string().optional().describe("Cookbook slug or id (ml_list_cookbooks). Can't be combined with the name filters."),
      query_filter: z
        .string()
        .optional()
        .describe('Advanced: Mealie filter, e.g. rating >= 4, lastMade <= "$NOW-30d", or lastMade IS NULL.'),
      order_by: z
        .enum(["name", "created_at", "updated_at", "last_made", "rating", "random"])
        .optional()
        .describe("Default: best match when q is set, otherwise newest first."),
      order: z.enum(["asc", "desc"]).default("desc"),
      page,
      per_page: perPage,
    }),
    async (i, ml) => {
      if (i.cookbook && (i.categories || i.tags || i.tools || i.foods)) {
        throw new Error("Mealie ignores categories, tags, tools and foods when cookbook is set. Use one or the other.");
      }
      const slugs = async (type: OrganizerType, wanted?: string[]) =>
        wanted && (await resolveOrganizers(ml, type, wanted)).map((o) => o.id);
      const [categories, tags, kitchenTools, foods] = await Promise.all([
        slugs("categories", i.categories),
        slugs("tags", i.tags),
        slugs("tools", i.tools),
        i.foods && resolveFoodIds(ml, i.foods),
      ]);
      const all = i.match === "all";
      const result = await ml.searchRecipes({
        search: i.q,
        categories,
        tags,
        tools: kitchenTools,
        foods,
        requireAllCategories: all,
        requireAllTags: all,
        requireAllTools: all,
        requireAllFoods: all,
        cookbook: i.cookbook,
        queryFilter: i.query_filter,
        orderBy: i.order_by,
        orderDirection: i.order,
        paginationSeed: i.order_by === "random" ? String(Date.now()) : undefined,
        page: i.page,
        perPage: i.per_page,
      });
      return pageOf(result, recipeSummary);
    },
  ),
  tool(
    "ml_get_recipe",
    "Recipe",
    "One recipe in full: times, servings, ingredients, steps, notes, nutrition, categories, tags and tools. An " +
      "ingredient with linked: false is plain text, which Mealie can't scale or combine on a shopping list.",
    z.object({ recipe: recipeRef }),
    async (i, ml) => recipeDetail(await ml.getRecipe(i.recipe)),
  ),
  tool(
    "ml_create_recipe",
    "Recipe",
    "Create a recipe from its parts. To save one from a website, use ml_import_recipe instead. Search first so you " +
      "don't add a duplicate. Returns the saved recipe: check its ingredients, since Mealie's parser can misread a line.",
    recipeFields.extend({ name: z.string().min(1) }),
    async (i, ml) => {
      const changes = await recipeChanges(ml, i);
      const slug = await ml.createRecipe(i.name);
      try {
        // Always set both lists: some Mealie versions start a new recipe with sample text.
        return recipeDetail(await ml.patchRecipe(slug, { recipeIngredient: [], recipeInstructions: [], ...changes }));
      } catch (err) {
        throw new Error(
          `The recipe was created as "${slug}", but saving its details failed: ${errorText(err)}. Retry with ml_update_recipe; don't create it again.`,
        );
      }
    },
  ),
  tool(
    "ml_import_recipe",
    "Recipe",
    "Save a recipe from a web page: Mealie reads the page and creates the recipe with its photo. Can take a minute. " +
      "Imported ingredients are usually plain text. Search first so you don't import a duplicate.",
    z.object({
      url: z.string().url(),
      include_tags: z.boolean().default(false).describe("Also create the page's keywords as tags (often messy)."),
      include_categories: z.boolean().default(false).describe("Also create the page's categories."),
    }),
    async (i, ml) => recipeDetail(await ml.getRecipe(await ml.importRecipe(i.url, i.include_tags, i.include_categories))),
    "write",
  ),
  tool(
    "ml_update_recipe",
    "Recipe",
    "Change a recipe. Only the fields sent change, but each list (ingredients, instructions, notes, categories, tags, " +
      "tools) is replaced whole: read the recipe first and send the full list. Lines sent back with the same text keep " +
      "their links; send a line's section again to keep its heading. Renaming a recipe changes its slug.",
    z.object({ recipe: recipeRef, changes: recipeFields.extend({ name: z.string().min(1).optional() }) }),
    async (i, ml) => {
      const { name, ...fields } = i.changes;
      const current = await ml.getRecipe(i.recipe);
      const body = { ...(name ? { name } : {}), ...(await recipeChanges(ml, fields, current)) };
      if (Object.keys(body).length === 0) throw new Error("No changes were sent.");
      return recipeDetail(await ml.patchRecipe(current.slug, body));
    },
  ),
  tool(
    "ml_parse_ingredients",
    "Recipe",
    "Preview how Mealie reads ingredient lines, without saving anything: quantity, unit, food and note, and whether " +
      "the food and unit already exist in Mealie.",
    z.object({ ingredients: z.array(z.string().min(1)).min(1).max(100) }),
    async (i, ml) =>
      (await ml.parseIngredients(i.ingredients)).map(({ ingredient: p }, n) =>
        compact({
          input: i.ingredients[n],
          quantity: p.quantity,
          unit: p.unit?.name,
          unit_known: p.unit ? Boolean(p.unit.id) : undefined,
          food: p.food?.name,
          food_known: Boolean(p.food?.id),
          note: p.note,
        }),
      ),
    "read",
  ),

  // --- Meal plans ----------------------------------------------------------------
  tool(
    "ml_get_meal_plan",
    "Meal plan",
    "The household's meal plan between two dates, in date order. With no dates, today's meals.",
    z.object({ start_date: date.optional(), end_date: date.optional().describe("Inclusive.") }),
    async (i, ml) => {
      const entries =
        i.start_date || i.end_date ? (await ml.listMealPlan(i.start_date, i.end_date)).items : await ml.mealsToday();
      return entries.map(planEntry);
    },
  ),
  tool(
    "ml_add_meal_plan_entries",
    "Meal plan",
    "Add one or more meals to the plan. Each entry needs a recipe, or a title for a meal with no recipe (\"Leftovers\"). " +
      "Existing entries are kept, so check ml_get_meal_plan for the same dates first.",
    z.object({
      entries: z
        .array(
          z
            .object({
              date,
              type: entryType,
              recipe: recipeRef.optional(),
              title: z.string().optional(),
              text: z.string().optional().describe("Note shown with the meal."),
              scale: z.coerce.number().positive().optional().describe("Multiplies the recipe, e.g. 2 for double."),
            })
            .refine((e) => e.recipe || e.title, "Each entry needs a recipe or a title."),
        )
        .min(1)
        .max(50),
    }),
    async (i, ml) => {
      // Look up every recipe first, so a wrong slug fails before anything is added.
      const ids = new Map<string, string>();
      for (const e of i.entries) {
        if (e.recipe && !ids.has(e.recipe)) ids.set(e.recipe, (await ml.getRecipe(e.recipe)).id);
      }
      const added: MlRecord[] = [];
      for (const e of i.entries) {
        try {
          const entry = await ml.createPlanEntry({
            date: e.date,
            entryType: e.type,
            title: e.title ?? "",
            text: e.text ?? "",
            recipeId: e.recipe ? ids.get(e.recipe) : null,
            ...(e.scale !== undefined ? { recipeScale: e.scale } : {}),
          });
          added.push(planEntry(entry));
        } catch (err) {
          throw new Error(
            `Added ${added.length} of ${i.entries.length} entries, then ${e.date} ${e.type} failed: ${errorText(err)}. ` +
              `Already added (don't add again): ${JSON.stringify(added)}`,
          );
        }
      }
      return { added };
    },
  ),
  tool(
    "ml_update_meal_plan_entry",
    "Meal plan",
    "Move or change one meal plan entry (id from ml_get_meal_plan). Only the fields sent change.",
    z.object({
      id: z.coerce.number().int().positive(),
      changes: z.object({
        date: date.optional(),
        type: entryType.optional(),
        recipe: recipeRef.nullable().optional().describe("Recipe slug or id; null removes the recipe."),
        title: z.string().optional(),
        text: z.string().optional(),
        scale: z.coerce.number().positive().optional(),
      }),
    }),
    async (i, ml) => {
      const c = i.changes;
      const { recipe, updatedAt, householdId, position, ...current } = await ml.getPlanEntry(i.id);
      const recipeId = c.recipe ? (await ml.getRecipe(c.recipe)).id : c.recipe;
      return planEntry(
        await ml.updatePlanEntry(i.id, {
          ...current,
          ...(c.date !== undefined ? { date: c.date } : {}),
          ...(c.type !== undefined ? { entryType: c.type } : {}),
          ...(recipeId !== undefined ? { recipeId } : {}),
          ...(c.title !== undefined ? { title: c.title } : {}),
          ...(c.text !== undefined ? { text: c.text } : {}),
          ...(c.scale !== undefined ? { recipeScale: c.scale } : {}),
        }),
      );
    },
  ),
  tool(
    "ml_delete_meal_plan_entry",
    "Meal plan",
    "Remove one entry from the meal plan (id from ml_get_meal_plan). The recipe itself is kept.",
    z.object({ id: z.coerce.number().int().positive() }),
    async (i, ml) => ({ removed: planEntry(await ml.deletePlanEntry(i.id)) }),
  ),

  // --- Shopping lists ----------------------------------------------------------------
  tool(
    "ml_list_shopping_lists",
    "Shopping list",
    "The household's shopping lists, with the recipes added to each. Use ml_get_shopping_list for the items.",
    z.object({}),
    async (_i, ml) =>
      (await ml.listShoppingLists()).items.map((l) =>
        compact({
          id: l.id,
          name: l.name,
          recipes: ((l.recipeReferences as MlRecord[] | undefined) ?? []).map(
            (ref) => (ref.recipe as { name?: string } | undefined)?.name,
          ),
          updated_at: l.updatedAt,
        }),
      ),
  ),
  tool(
    "ml_get_shopping_list",
    "Shopping list",
    "One shopping list and its items. Checked-off items are only counted unless include_checked is true.",
    z.object({ list_id: uuid, include_checked: z.boolean().default(false) }),
    async (i, ml) => shoppingList(await ml.getShoppingList(i.list_id), i.include_checked),
  ),
  tool(
    "ml_create_shopping_list",
    "Shopping list",
    "Create an empty shopping list.",
    z.object({ name: z.string().min(1) }),
    async (i, ml) => shoppingList(await ml.createShoppingList(i.name), false),
  ),
  tool(
    "ml_add_shopping_items",
    "Shopping list",
    'Add items to a shopping list, e.g. ["2 lbs chicken thighs", "paper towels"]. Mealie adds the amount to an ' +
      "unchecked item for the same food instead of listing it twice (that shows under updated).",
    z.object({ list_id: uuid, items: z.array(z.string().min(1)).min(1).max(100), parse }),
    async (i, ml) => {
      const built = i.parse ? await buildIngredients(ml, i.items) : i.items.map(asText);
      return itemChanges(
        await ml.createShoppingItems(
          built.map(({ originalText: _originalText, ...item }) => ({
            ...item,
            shoppingListId: i.list_id,
            foodId: item.food?.id ?? null,
            unitId: item.unit?.id ?? null,
          })),
        ),
      );
    },
  ),
  tool(
    "ml_update_shopping_items",
    "Shopping list",
    "Check items off (or uncheck them), or change their quantity or note (ids from ml_get_shopping_list). Only the " +
      "fields sent change. Mealie may combine an unchecked item with a matching one (shown under merged_away).",
    z.object({
      items: z
        .array(
          z.object({
            id: uuid,
            checked: z.boolean().optional(),
            quantity: z.coerce.number().min(0).optional(),
            note: z.string().optional().describe("For a plain-text item, this is the item's whole text."),
          }),
        )
        .min(1)
        .max(100),
    }),
    async (i, ml) => {
      const { items } = await ml.getShoppingItems(i.items.map((x) => x.id));
      const byId = new Map(items.map((x) => [x.id, x]));
      const missing = i.items.filter((x) => !byId.has(x.id.toLowerCase())).map((x) => x.id);
      if (missing.length > 0) throw new Error(`No shopping list item with id: ${missing.join(", ")}. Nothing was changed.`);
      return itemChanges(
        await ml.updateShoppingItems(
          i.items.map(({ id, ...changes }) => {
            // `display` is left out so Mealie works it out again from the new values.
            const { display, label, createdAt, updatedAt, ...current } = byId.get(id.toLowerCase()) as MlShoppingItem;
            return { ...current, ...changes };
          }),
        ),
      );
    },
  ),
  tool(
    "ml_add_recipes_to_shopping_list",
    "Shopping list",
    "Add the ingredients of one or more recipes to a shopping list, scaled. Linked ingredients for the same food are " +
      "combined. Adding a recipe again adds its amounts again.",
    z.object({
      list_id: uuid,
      recipes: z
        .array(
          z.object({
            recipe: recipeRef,
            scale: z.coerce.number().positive().default(1).describe("Multiplies the recipe, e.g. 2 for double."),
          }),
        )
        .min(1)
        .max(30),
    }),
    async (i, ml) => {
      const recipes = await Promise.all(
        i.recipes.map(async (r) => ({
          recipeId: (await ml.getRecipe(r.recipe)).id,
          recipeIncrementQuantity: r.scale,
        })),
      );
      return shoppingList(await ml.addRecipesToShoppingList(i.list_id, recipes), false);
    },
  ),

  // --- Lookups -------------------------------------------------------------------------
  tool(
    "ml_get_me",
    "Account",
    "Which Mealie user and household this connection acts as, and what they may do.",
    z.object({}),
    async (_i, ml) => {
      const me = await ml.me();
      return {
        username: me.username,
        full_name: me.fullName,
        group: me.group,
        household: me.household,
        admin: me.admin,
        can_organize: me.canOrganize,
        can_manage_household: me.canManageHousehold,
      };
    },
  ),
  tool(
    "ml_list_organizers",
    "Lookup",
    "List Mealie's categories, tags or kitchen tools, with how many recipes use each.",
    z.object({ type: z.enum(["categories", "tags", "tools"]), search: z.string().optional() }),
    async (i, ml) =>
      (await ml.listOrganizers(i.type, { search: i.search, perPage: -1 })).items.map((o) =>
        compact({ name: o.name, slug: o.slug, recipe_count: o.recipeCount }),
      ),
  ),
  tool(
    "ml_create_organizer",
    "Lookup",
    "Create a category, tag or kitchen tool. Check ml_list_organizers first so you don't add a near-duplicate.",
    z.object({ type: z.enum(["categories", "tags", "tools"]), name: z.string().min(1) }),
    async (i, ml) => {
      const o = await ml.createOrganizer(i.type, i.name);
      return { name: o.name, slug: o.slug };
    },
  ),
  tool(
    "ml_search_foods",
    "Lookup",
    "Search the foods Mealie knows, which ingredients and shopping items can link to.",
    z.object({ search: z.string().optional(), page, per_page: perPage }),
    async (i, ml) =>
      pageOf(await ml.listFoods({ search: i.search, page: i.page, perPage: i.per_page }), (f) =>
        compact({
          name: f.name,
          plural: f.pluralName,
          label: (f.label as { name?: string } | null | undefined)?.name,
          recipe_count: f.recipeCount,
        }),
      ),
  ),
  tool(
    "ml_list_units",
    "Lookup",
    "List the units Mealie knows (cup, tablespoon, pound...).",
    z.object({ search: z.string().optional() }),
    async (i, ml) =>
      (await ml.listUnits({ search: i.search, perPage: -1 })).items.map((u) =>
        compact({ name: u.name, plural: u.pluralName, abbreviation: u.abbreviation }),
      ),
  ),
  tool(
    "ml_list_cookbooks",
    "Lookup",
    "List the household's cookbooks (saved recipe filters). Pass a slug to ml_search_recipes to see its recipes.",
    z.object({}),
    async (_i, ml) =>
      (await ml.listCookbooks()).items.map((c) =>
        compact({ name: c.name, slug: c.slug, description: c.description, filter: c.queryFilterString }),
      ),
  ),
];

export const mealieConnector: AppConnector = {
  id: "mealie",
  displayName: "Mealie",
  configSchema,
  async healthCheck(cfg): Promise<HealthCheckResult> {
    try {
      const ml = client(cfg);
      const [about, me] = await Promise.all([ml.about(), ml.me()]);
      const who = `${me.username ?? "unknown user"} (${me.household ?? "?"} household${me.admin ? ", admin" : ""})`;
      return { ok: true, detail: `${about.version ?? "?"} as ${who}` };
    } catch (err) {
      return { ok: false, detail: errorText(err) };
    }
  },
  getTools(_cfg) {
    return tools;
  },
};
