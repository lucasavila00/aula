// The small app of the tests: parsers from `b.Object` of `@beff/client`, and from the runtypes that Beff
// generates for an optional field.
import { b, type BeffParser } from "@beff/client";
import {
  AnyOfRuntype,
  buildParserFromRuntype,
  NullishRuntype,
  ObjectRuntype,
  OptionalFieldRuntype,
  TypeofRuntype,
} from "@beff/client/runtime";

import { defineApp } from "../src/index.ts";

const HomeProps = b.Object({ title: b.String() });
const RecipeProps = b.Object({ kitchen: b.String(), recipe: b.String() });
const ReviewsProps = b.Object({ kitchen: b.String(), recipe: b.String(), offset: b.Number() });
const PrintProps = b.Object({
  kitchen: b.String(),
  edition: b.String(),
  kind: b.String(),
  n: b.Number(),
});
const ErrorProps = b.Object({ status: b.Number(), message: b.String() });

interface ReviewsQuery {
  readonly offset?: number | null | undefined;
}

const number = new TypeofRuntype(undefined, "number");
const nullish = [new NullishRuntype(undefined, "null"), new NullishRuntype(undefined, "undefined")];

const ReviewsSearch: BeffParser<ReviewsQuery> = buildParserFromRuntype(
  new ObjectRuntype(
    undefined,
    {
      offset: new OptionalFieldRuntype(new AnyOfRuntype(undefined, [...nullish, number])),
    },
    [],
  ),
  "ReviewsSearch",
  false,
);
const PrintParams = b.Object({
  kitchen: b.String(),
  edition: b.String(),
  kind: b.String(),
  n: b.Number(),
});
// Beff generates the fields of a type in the order of their names.
const PublishRecipe = b.Object({
  recipe: b.String(),
  edition: b.String(),
  kitchen: b.String(),
});
export const app = defineApp({
  components: {
    Home: HomeProps,
    Recipe: RecipeProps,
    Reviews: ReviewsProps,
    Print: PrintProps,
    Error: ErrorProps,
  },
  pages: {
    "/": { component: "Home" },
    "/kitchens/{kitchen}/recipes/{...recipe}": { component: "Recipe" },
    "/kitchens/{kitchen}/recipes/{...recipe}/{step}": { component: "Recipe" },
    "/kitchens/{kitchen}/reviews/{...recipe}": { component: "Reviews", search: ReviewsSearch },
    "/kitchens/{kitchen}/prints/{edition}/{kind}/{n}": { component: "Print", params: PrintParams },
  },
  actions: { "/{shop}/actions/recipe/publish": PublishRecipe },
});
