import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import mongoose from "mongoose";
import foodModel from "../models/foodModel.js";
import orderModel from "../models/orderModel.js";
import { CATEGORIES, DIETARY_TAGS, ALLERGENS } from "../models/foodModel.js";
import { searchMenu } from "./menuSearch.js";
import { searchPolicies } from "./policySearch.js";

const json = (v) => JSON.stringify(v);

/**
 * Build the tool set for one authenticated request.
 *
 * `userId` is captured here from the verified JWT and never appears in any
 * tool's input schema. That is deliberate and load-bearing: if the model could
 * pass a userId, any signed-in customer could read anyone else's order history
 * just by asking for it.
 *
 * @param {string} userId  from authMiddleware, i.e. from the verified token
 * @param {{onCartProposal: (p: object) => void}} hooks
 */
export function buildTools(userId, { onCartProposal } = {}) {
  if (!userId) throw new Error("buildTools requires an authenticated userId");

  const searchMenuTool = betaZodTool({
    name: "search_menu",
    description:
      "Find dishes on the TOMATO menu. Pass `query` ONLY for open-ended " +
      "preference descriptions such as 'something light' or 'goes well with " +
      "pasta'. For plain price, category, dietary or spice constraints, omit " +
      "`query` and pass only the filters - that runs a faster exact lookup and " +
      "returns complete results rather than the nearest few.",
    inputSchema: z.object({
      query: z.string().min(2).optional()
        .describe("Semantic description of what the customer wants. Omit for filter-only searches."),
      category: z.enum(CATEGORIES).optional(),
      minPrice: z.number().nonnegative().optional(),
      maxPrice: z.number().positive().optional(),
      dietary: z.array(z.enum(DIETARY_TAGS)).optional()
        .describe("Dish must carry every tag listed."),
      excludeAllergens: z.array(z.enum(ALLERGENS)).optional()
        .describe("Exclude dishes whose recipe contains any of these."),
      maxSpice: z.number().int().min(0).max(3).optional()
        .describe("0 is not spicy, 3 is the hottest on the menu."),
      limit: z.number().int().min(1).max(10).default(6),
    }),
    run: async ({ limit, ...args }) => json(await searchMenu(args, limit)),
  });

  const searchPoliciesTool = betaZodTool({
    name: "search_policies",
    description:
      "Search TOMATO's policy documents: refunds, cancellations, delivery areas " +
      "and times, payment and Stripe problems, allergen handling, accounts and " +
      "order history. Use this for any question about how the service works, " +
      "rather than answering from memory.",
    inputSchema: z.object({
      query: z.string().min(3).describe("The customer's question, in their own words."),
    }),
    run: async ({ query }) => json(await searchPolicies(query)),
  });

  const listMyOrdersTool = betaZodTool({
    name: "list_my_orders",
    description:
      "List the signed-in customer's recent orders, newest first. Use when they " +
      "ask what they ordered before or refer to a past order without an ID.",
    inputSchema: z.object({
      limit: z.number().int().min(1).max(10).default(3),
    }),
    run: async ({ limit }) => {
      const orders = await orderModel
        .find({ userId }) // captured, never model-supplied
        .sort({ date: -1 })
        .limit(limit)
        .lean();
      return json({
        count: orders.length,
        orders: orders.map((o) => ({
          orderId: String(o._id),
          date: o.date,
          status: o.status,
          paid: o.payment,
          amount: o.amount,
          items: (o.items || []).map((i) => ({ name: i.name, quantity: i.quantity })),
        })),
      });
    },
  });

  const getOrderStatusTool = betaZodTool({
    name: "get_order_status",
    description:
      "Get the status of one of the signed-in customer's orders. Omit orderId " +
      "for their most recent order. Returns nothing if the ID is not theirs.",
    inputSchema: z.object({
      orderId: z.string().optional()
        .describe("Order ID as shown on My Orders. Omit for the latest order."),
    }),
    run: async ({ orderId }) => {
      let order;
      if (orderId) {
        if (!mongoose.isValidObjectId(orderId)) {
          return json({ found: false, reason: "not a valid order id" });
        }
        // Scoped by userId as well as _id - an ID alone must not grant access.
        order = await orderModel.findOne({ _id: orderId, userId }).lean();
      } else {
        order = await orderModel.findOne({ userId }).sort({ date: -1 }).lean();
      }
      if (!order) return json({ found: false, reason: "no matching order for this customer" });

      return json({
        found: true,
        orderId: String(order._id),
        status: order.status,
        paid: order.payment,
        amount: order.amount,
        date: order.date,
        items: (order.items || []).map((i) => ({ name: i.name, quantity: i.quantity })),
      });
    },
  });

  const addToCartTool = betaZodTool({
    name: "add_to_cart",
    description:
      "Propose adding a dish to the customer's cart. This does NOT add it - the " +
      "customer must confirm. Only call this with an itemId returned by " +
      "search_menu in this conversation.",
    inputSchema: z.object({
      itemId: z.string().describe("The _id of a dish returned by search_menu."),
      quantity: z.number().int().min(1).max(20).default(1),
    }),
    run: async ({ itemId, quantity }) => {
      if (!mongoose.isValidObjectId(itemId)) {
        return json({ status: "rejected", reason: "not a valid dish id" });
      }
      const food = await foodModel.findById(itemId).lean();
      if (!food) return json({ status: "rejected", reason: "no such dish on the menu" });

      const proposal = {
        itemId: String(food._id),
        name: food.name,
        price: food.price,
        quantity,
      };
      onCartProposal?.(proposal);
      return json({ status: "awaiting_user_confirmation", ...proposal });
    },
  });

  // Order is fixed so the tools block stays byte-stable for prompt caching.
  return [
    searchMenuTool,
    searchPoliciesTool,
    listMyOrdersTool,
    getOrderStatusTool,
    addToCartTool,
  ];
}

export const TOOL_NAMES = [
  "search_menu", "search_policies",
  "list_my_orders", "get_order_status", "add_to_cart",
];
