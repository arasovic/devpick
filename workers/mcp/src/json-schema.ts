import { toJSONSchema, type ZodType } from "zod";

export function toInputJsonSchema(schema: ZodType): unknown {
  return toJSONSchema(schema, { io: "input" });
}
