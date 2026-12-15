/**
 * Canvas Tools - parameter schemas and argument validation
 * Path: src/canvasTools/schema.ts
 *
 * Tool parameters use only the JSON Schema subset every target model accepts (Gemini function
 * declarations, MCP, OpenAI): `type` (object / string / number / integer / boolean / array),
 * `enum`, `required`, `description`, plus `properties` / `items` to nest. No `oneOf`, `$ref`,
 * `patternProperties`, defaults or formats. The same schema validates incoming arguments, so the
 * model gets the same rules it was told about.
 */

export type ToolSchema =
  | ToolObjectSchema
  | { type: 'string'; description?: string; enum?: readonly string[] }
  | { type: 'number' | 'integer'; description?: string }
  | { type: 'boolean'; description?: string }
  | { type: 'array'; description?: string; items: ToolSchema };

export interface ToolObjectSchema {
  type: 'object';
  description?: string;
  properties: Record<string, ToolSchema>;
  required?: readonly string[];
}

function typeError(path: string, expected: string): string {
  return `"${path}" must be ${expected}`;
}

/** Returns the first problem with `value` against `schema`, or null when it is valid. */
export function validateArgs(schema: ToolSchema, value: unknown, path = ''): string | null {
  switch (schema.type) {
    case 'object': {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return path ? typeError(path, 'an object') : 'arguments must be an object';
      }
      const record = value as Record<string, unknown>;
      for (const key of schema.required ?? []) {
        if (record[key] === undefined) return `missing required argument "${join(path, key)}"`;
      }
      for (const [key, child] of Object.entries(record)) {
        const childSchema = schema.properties[key];
        if (!childSchema) {
          const known = Object.keys(schema.properties).join(', ');
          return `unknown argument "${join(path, key)}" (known: ${known})`;
        }
        if (child === undefined) continue;
        const problem = validateArgs(childSchema, child, join(path, key));
        if (problem) return problem;
      }
      return null;
    }
    case 'string':
      if (typeof value !== 'string') return typeError(path, 'a string');
      if (schema.enum && !schema.enum.includes(value)) {
        return typeError(path, `one of ${schema.enum.join(', ')} (got "${value}")`);
      }
      return null;
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) ? null : typeError(path, 'a number');
    case 'integer':
      return Number.isInteger(value) ? null : typeError(path, 'an integer');
    case 'boolean':
      return typeof value === 'boolean' ? null : typeError(path, 'a boolean');
    case 'array': {
      if (!Array.isArray(value)) return typeError(path, 'an array');
      for (let i = 0; i < value.length; i++) {
        const problem = validateArgs(schema.items, value[i], `${path}[${i}]`);
        if (problem) return problem;
      }
      return null;
    }
  }
}

function join(path: string, key: string): string {
  return path ? `${path}.${key}` : key;
}
