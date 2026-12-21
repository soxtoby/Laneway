// Reads JSON against a JSON Schema written as a literal, so one definition gives a file's fields, their check and their
// type. The walkthrough tool ships as one small file, so it reads its source with this instead of carrying a schema library.
// It knows only the keywords the walkthrough's schema uses.

export interface Schema {
    $schema?: string
    title?: string
    description?: string
    type?: "object" | "array" | "string" | "number" | "null"
    anyOf?: readonly Schema[]
    properties?: Readonly<Record<string, Schema>>
    required?: readonly string[]
    /** `false` names any other field as a problem; `{}` says others are welcome. */
    additionalProperties?: false | Record<string, never>
    items?: Schema
    minItems?: number
    pattern?: string
    /** A string with a least length is prose, and is read trimmed. */
    minLength?: number
    minimum?: number
    exclusiveMinimum?: number
}

/** What a schema's JSON reads as. */
export type FromSchema<S> = S extends { anyOf: readonly (infer Alternative)[] } ? FromSchema<Alternative>
    : S extends { type: "string" } ? string
    : S extends { type: "number" } ? number
    : S extends { type: "null" } ? null
    : S extends { type: "array"; items: infer Item } ? FromSchema<Item>[]
    : S extends { type: "object"; properties: infer Fields } ? FromFields<Fields, S extends { required: readonly (infer Key)[] } ? Key : never>
    : unknown

type FromFields<Fields, Required> =
    & { -readonly [Key in keyof Fields as Key extends Required ? Key : never]: FromSchema<Fields[Key]> }
    & { -readonly [Key in keyof Fields as Key extends Required ? never : Key]?: FromSchema<Fields[Key]> }

export type Parsed<T> = { ok: true; value: T } | { ok: false; problems: string[] }

/** The value as its schema reads it, or each thing wrong with it, under its path: `screens[0].hotspots[1].w: must be above 0`. */
export function readJson<S extends Schema>(schema: S, input: unknown): Parsed<FromSchema<S>> {
    let problems: string[] = []
    let value = read(schema, input, "", problems)
    return problems.length ? { ok: false, problems } : { ok: true, value: value as FromSchema<S> }
}

let names: Record<string, string> = { string: "text", number: "a number", array: "a list", object: "an object", null: "null" }

function read(schema: Schema, value: unknown, path: string, problems: string[]): unknown {
    let report = (problem: string) => problems.push(`${path || "(top)"}: ${problem}`)

    if (schema.anyOf) {
        let attempts = schema.anyOf.map(alternative => {
            let found: string[] = []
            return { value: read(alternative, value, path, found), found }
        })
        let fits = attempts.find(attempt => !attempt.found.length)
        if (!fits)
            problems.push(...attempts[0]!.found)
        return fits ? fits.value : value
    }

    if (schema.type == "string" && typeof value == "string") {
        let text = schema.minLength == undefined ? value : value.trim()
        if (text.length < (schema.minLength ?? 0))
            report(atLeast(schema.minLength!, "character"))
        else if (schema.pattern && !new RegExp(schema.pattern).test(text))
            report(`doesn't match ${schema.pattern}`)
        return text
    }

    if (schema.type == "number" && typeof value == "number" && Number.isFinite(value)) {
        if (schema.minimum != undefined && value < schema.minimum)
            report(`must be at least ${schema.minimum}`)
        if (schema.exclusiveMinimum != undefined && value <= schema.exclusiveMinimum)
            report(`must be above ${schema.exclusiveMinimum}`)
        return value
    }

    if (schema.type == "array" && Array.isArray(value)) {
        if (value.length < (schema.minItems ?? 0))
            report(atLeast(schema.minItems!, "item"))
        let { items } = schema
        return items ? value.map((item, index) => read(items, item, `${path}[${index}]`, problems)) : value
    }

    if (schema.type == "object" && kind(value) == "object") {
        let fields = schema.properties ?? {}
        let given = Object.entries(value as object)
        let within = (key: string) => path ? `${path}.${key}` : key
        schema.required?.filter(key => !Object.hasOwn(value as object, key)).forEach(key => problems.push(`${within(key)}: is missing`))
        if (schema.additionalProperties === false)
            given.filter(([key]) => !Object.hasOwn(fields, key)).forEach(([key]) => report(`has an unknown field "${key}"`))
        return Object.fromEntries(given.map(([key, field]) => [key, Object.hasOwn(fields, key) ? read(fields[key]!, field, within(key), problems) : field]))
    }

    if (schema.type == "null" && value === null)
        return value

    report(`expected ${names[schema.type!]}, not ${names[kind(value)] ?? String(value)}`)
    return value
}

function kind(value: unknown) {
    return value === null ? "null" : Array.isArray(value) ? "array" : typeof value == "number" && !Number.isFinite(value) ? "" : typeof value
}

function atLeast(count: number, unit: string) {
    return `needs at least ${count} ${count == 1 ? unit : `${unit}s`}`
}
