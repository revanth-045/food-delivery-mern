import mongoose from "mongoose";

export const CATEGORIES = [
  "Salad", "Rolls", "Deserts", "Sandwich",
  "Cake", "Pure Veg", "Pasta", "Noodles",
];

export const ALLERGENS = [
  "gluten", "dairy", "egg", "nuts", "soy", "sesame", "shellfish",
];

export const DIETARY_TAGS = [
  "vegetarian", "vegan", "gluten-free", "halal",
];

const foodSchema = new mongoose.Schema({
  name: { type: String, required: true },
  description: { type: String, required: true },
  price: { type: Number, required: true },
  image: { type: String, required: true },
  category: { type: String, required: true },

  // Retrievable detail + filterable facets. Everything here is either
  // searched semantically (ingredients) or used as an Atlas pre-filter.
  ingredients: { type: [String], default: [] },
  allergens: { type: [String], enum: ALLERGENS, default: [] },
  dietary: { type: [String], enum: DIETARY_TAGS, default: [] },
  spiceLevel: { type: Number, min: 0, max: 3, default: 0 },
  calories: { type: Number },
  prepMinutes: { type: Number },

  // Vector + provenance. `select: false` keeps 1024 floats per item out of
  // /api/food/list, which the storefront calls on every page load.
  embedding: { type: [Number], select: false },
  embeddingText: { type: String, select: false },
  embeddedAt: { type: Date, select: false },
});

const foodModel = mongoose.models.food || mongoose.model("food", foodSchema);

export default foodModel;
