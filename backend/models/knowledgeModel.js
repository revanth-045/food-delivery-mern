import mongoose from "mongoose";

/**
 * One `##` section of a knowledge/*.md file. Separate collection from `foods`
 * because the two have different shapes and different Atlas indexes.
 */
const knowledgeSchema = new mongoose.Schema({
  docId: { type: String, required: true },      // "allergens.md"
  docTitle: { type: String, required: true },   // "Allergens"
  heading: { type: String, required: true },    // "Cross-contamination"
  text: { type: String, required: true },       // what the model is shown
  contentHash: { type: String, required: true, index: true },

  embedding: { type: [Number], select: false },
  embeddingText: { type: String, select: false },
  embeddedAt: { type: Date, select: false },
});

knowledgeSchema.index({ docId: 1, heading: 1 }, { unique: true });

const knowledgeModel =
  mongoose.models.knowledge || mongoose.model("knowledge", knowledgeSchema);

export default knowledgeModel;
