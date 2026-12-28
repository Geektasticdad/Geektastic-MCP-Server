# Mealie Tools Reference

Every tool below is contributed by the **Mealie** connector, which connects to
a self-hosted [Mealie](https://mealie.io) instance (written against v3.33.0).
An admin can enable or disable each tool individually under **Tools** (see
[Administrator Guide](02-Admin-Guide.md#tools)).

## Setting up the connection

1. In Mealie, sign in as the user Claude should act as. A separate, non-admin
   user in your household is best: Mealie tokens have **no read-only option**,
   so a token can do whatever its user can.
2. Open that user's profile, go to **API Tokens** (`/user/profile/api-tokens`),
   and create a token. It is shown once.
3. In this server's Web UI, go to **Connections → Add connection**, choose
   **Mealie**, and enter Mealie's root URL (for example
   `https://recipes.example.com`, no `/api` suffix) and the token.
4. The health check shows the Mealie version, user and household. To make the
   connection read-only, turn off the write tools under **Tools**.

**What the tools can't do:** delete recipes, shopping lists or shopping items
(items can be checked off), upload photos, or reach Mealie's admin, user
management or backup pages.

## How ingredients work

Mealie can scale an ingredient, and combine it with others on a shopping list,
only when it's **linked** to a food in Mealie's food list. The tools take
ordinary lines ("2 cups flour, sifted") and let Mealie's parser split them:

- If Mealie knows the food (and the unit, if there is one), the line is linked.
- Otherwise it's kept as plain text, exactly as typed. `ml_create_recipe` and
  `ml_update_recipe` can add unknown foods with `create_missing_foods: true`.
- `ml_get_recipe` shows `linked` on each ingredient, and `ml_parse_ingredients`
  previews the result without saving.

## Recipes

| Tool | What it does |
|---|---|
| `ml_search_recipes` | Search by text (`q`), or by names of `categories`, `tags`, `tools` and `foods` (`match`: all or any), or by `cookbook`. `query_filter` takes Mealie's own filter syntax. Returns summaries. |
| `ml_get_recipe` | One recipe in full, by slug or id. |
| `ml_create_recipe` | Create a recipe from its parts. Categories, tags and tools must already exist. |
| `ml_import_recipe` | Create a recipe from a web page's URL. |
| `ml_update_recipe` | Change only the fields sent. Each list (ingredients, instructions, notes, categories, tags, tools) is replaced whole. |
| `ml_parse_ingredients` | Preview how Mealie reads ingredient lines. Saves nothing. |

## Meal plans

| Tool | What it does |
|---|---|
| `ml_get_meal_plan` | Entries between two dates, or today's meals with no dates. |
| `ml_add_meal_plan_entries` | Add up to 50 meals: each has a date, a type (breakfast, lunch, dinner, side, snack, drink, dessert) and a recipe or title. |
| `ml_update_meal_plan_entry` | Move or change one entry. |
| `ml_delete_meal_plan_entry` | Remove one entry. The recipe is kept. |

## Shopping lists

| Tool | What it does |
|---|---|
| `ml_list_shopping_lists` | The household's lists. |
| `ml_get_shopping_list` | One list's items. Checked items are only counted unless `include_checked` is true. |
| `ml_create_shopping_list` | Create an empty list. |
| `ml_add_shopping_items` | Add items as text. Mealie adds to an existing unchecked item for the same food. |
| `ml_update_shopping_items` | Check items off or uncheck them, or change a quantity or note. |
| `ml_add_recipes_to_shopping_list` | Add recipes' ingredients, scaled. |

## Account and lookups

| Tool | What it does |
|---|---|
| `ml_get_me` | The Mealie user and household the token acts as, and its permissions. |
| `ml_list_organizers` | Categories, tags or kitchen tools, with recipe counts. |
| `ml_create_organizer` | Create a category, tag or kitchen tool. |
| `ml_search_foods` | Search the food list. |
| `ml_list_units` | The units Mealie knows. |
| `ml_list_cookbooks` | The household's cookbooks. |
