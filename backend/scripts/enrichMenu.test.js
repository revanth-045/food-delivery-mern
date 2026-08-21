/** node --test scripts/enrichMenu.test.js */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { norm, same, computeChanges, indexByName } from "./enrichMenu.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const { items } = JSON.parse(
  fs.readFileSync(path.join(HERE, "../data/menuEnrichment.json"), "utf8")
);
const find = (n) => items.find((i) => i.name === n);

test("norm survives the trailing space in the seed data", () => {
  assert.equal(norm("Garlic Mushroom "), norm("Garlic Mushroom"));
  assert.equal(norm("  VEG   Noodles "), "veg noodles");
});

test("same compares arrays by value, not identity", () => {
  assert.ok(same(["gluten", "soy"], ["gluten", "soy"]));
  assert.ok(!same(["gluten", "soy"], ["soy", "gluten"]));
  assert.ok(!same(["gluten"], ["gluten", "soy"]));
  assert.ok(same(2, 2));
  assert.ok(!same(2, 3));
});

test("a doc matching the enrichment produces no writes (idempotent)", () => {
  const item = find("Veg Noodles");
  assert.deepEqual(computeChanges({ ...item }, item), {});
});

test("only the differing fields are written", () => {
  const item = find("Greek salad");
  const doc = { ...item, description: "Food provides essential nutrients", spiceLevel: 3 };
  assert.deepEqual(Object.keys(computeChanges(doc, item)).sort(), ["description", "spiceLevel"]);
});

test("a stale seed doc gets every enrichment field", () => {
  const item = find("Chicken Pasta");
  const doc = { name: item.name, description: "old", price: 24, category: "Pasta" };
  const changes = computeChanges(doc, item);
  for (const f of ["description","ingredients","allergens","dietary","spiceLevel","calories","prepMinutes"]) {
    assert.ok(f in changes, `expected ${f} to be written`);
  }
});

test("name is only rewritten under --fix-names", () => {
  const item = find("Garlic Mushroom");
  const doc = { ...item, name: "Garlic Mushroom " };
  assert.ok(!("name" in computeChanges(doc, item)));
  assert.equal(computeChanges(doc, item, { fixNames: true }).name, "Garlic Mushroom");
});

test("the trailing-space doc still matches by index lookup", () => {
  const idx = indexByName([{ name: "Garlic Mushroom ", category: "Pure Veg" }], () => {});
  assert.ok(idx.get(norm("Garlic Mushroom")));
});

test("duplicate names are reported, not silently merged", () => {
  const warnings = [];
  const idx = indexByName(
    [{ name: "Veg salad" }, { name: "veg  salad " }],
    (m) => warnings.push(m)
  );
  assert.equal(idx.size, 1);
  assert.equal(warnings.length, 1);
});

test("every enriched item is internally consistent", () => {
  const ALLERGENS = ["gluten","dairy","egg","nuts","soy","sesame","shellfish"];
  const DIETARY = ["vegetarian","vegan","gluten-free","halal"];
  for (const i of items) {
    assert.ok(i.description.length > 80, `${i.name}: description too thin`);
    assert.ok(i.ingredients.length >= 3, `${i.name}: needs ingredients to retrieve on`);
    i.allergens.forEach((a) => assert.ok(ALLERGENS.includes(a), `${i.name}: bad allergen ${a}`));
    i.dietary.forEach((d) => assert.ok(DIETARY.includes(d), `${i.name}: bad dietary tag ${d}`));
    assert.ok(i.spiceLevel >= 0 && i.spiceLevel <= 3, `${i.name}: spiceLevel out of range`);

    // the facets the assistant will filter on must not contradict each other
    if (i.dietary.includes("vegan")) {
      assert.ok(!i.allergens.includes("dairy"), `${i.name}: vegan but contains dairy`);
      assert.ok(!i.allergens.includes("egg"), `${i.name}: vegan but contains egg`);
    }
    if (i.dietary.includes("gluten-free")) {
      assert.ok(!i.allergens.includes("gluten"), `${i.name}: gluten-free but contains gluten`);
    }
    if (i.dietary.includes("vegan")) {
      assert.ok(i.dietary.includes("vegetarian"), `${i.name}: vegan must also be vegetarian`);
    }
  }
});
