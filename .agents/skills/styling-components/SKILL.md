---
name: styling-components
description: Conventions for styling React components with Tailwind and class-variance-authority (cva). Covers keeping classes on the element they style, joining conditional classes with a helper, declaring variants with cva and typing props from them, when repeated styles should become a component, and using theme tokens over arbitrary values. Use when writing, editing or reviewing React/JSX/TSX styled with Tailwind, even a one-line tweak, including when a class depends on a prop or state, when building a Button, Badge or Input with several looks, when markup repeats the same utilities, or when cx, clsx, cn, cva, compoundVariants, VariantProps or values like w-[13px] come up.
license: Apache-2.0
metadata:
  author: nickrmurphy
---

# Styling components

A reader looking at an element should see what it looks like without following
an indirection, and a reader looking at a component should see every visual
state it supports in one place.

## Keep classes on the element

Write the class string on the element it styles. Don't move it to a constant, a
`styles` object or a function that returns it.

Repeating a class string is fine. Two elements that match today usually match by
coincidence, and a shared constant turns that into a contract: changing one
means editing both or undoing the extraction.

```tsx
// Avoid: SLOT names nothing a reader can picture.
const SLOT = "w-4 shrink-0 self-center";
<span className={cx(SLOT, "text-gray-500")} />

// Prefer
<span className="w-4 shrink-0 self-center text-gray-500" />
```

## Extract a component when copies must change together

A component keeps the structure, classes, ARIA attributes and event handlers
together. A shared string covers only the classes, so the rest drifts. Extract
when both are true:

1. The copies would have to change together, rather than happening to match.
2. You can name it. `TypePicker` names something; `Wrapper` and `StyledBox`
   don't.

## Join conditional classes with a helper

```tsx
// Avoid
<p className={`min-w-0 flex-1 ${isComplete ? "line-through" : ""}`}>{text}</p>

// Prefer
<p className={cx("min-w-0 flex-1", isComplete && "line-through")}>{text}</p>
```

- Don't build class strings with template literals, `+` or `join`. Tailwind only
  generates classes it finds whole in the source, so `` `text-${color}` ``
  produces no CSS. Map the value to complete class names instead.
- Use the helper the project already has (`cx`, `clsx`, `classnames` or `cn`),
  and don't add a second one. If there is none, write a small one rather than
  adding a dependency:

  ```ts
  export function cx(...classes: Array<string | false | null | undefined>): string {
    return classes.filter(Boolean).join(" ");
  }
  ```

- Beyond one or two independent conditions, or when classes depend on a
  combination of props, declare variants with `cva`.

## Declare variants with cva

One `cva` call lists every visual state a component supports, and the
component's props are typed from it, so the props can't promise a state that
doesn't exist.

Define it at module scope. It is a typed declaration of states, not a bare class
constant.

```tsx
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

const button = cva("inline-flex items-center rounded-md", {
  variants: {
    intent: { primary: "bg-blue-600 text-white", quiet: "text-gray-600" },
    size: { sm: "h-7 px-2", md: "h-9 px-3" },
  },
  compoundVariants: [{ intent: "primary", size: "md", className: "shadow-sm" }],
  defaultVariants: { intent: "primary", size: "md" },
});

type ButtonProps = ComponentProps<"button"> & VariantProps<typeof button>;

export function Button({ intent, size, className, ...props }: ButtonProps) {
  return <button className={button({ intent, size, className })} {...props} />;
}
```

Use the project's own theme tokens in place of these colors.

### Variants

- Name the states with strings: `status: { complete, incomplete }`, not
  `isComplete: { true, false }`. A third state can then be added without
  changing call sites. Use a boolean only for something that can never have a
  third state, such as `disabled`.
- Put classes that depend on a combination in `compoundVariants`, not in a
  condition at the call site.
- Don't override one variant's class from another. `cva` only joins strings, and
  Tailwind's stylesheet order picks the winner, not the order in `className`. A
  `px-1` added after `px-2` does nothing. Let a compound variant, or a
  `className` passed by a caller, set only properties that nothing else sets,
  unless the project merges classes with `tailwind-merge`.

### Props

- Derive props with `VariantProps<typeof button>`. A hand-written union is a
  second source of truth, and nothing fails when the two disagree.
- Give each variant a default, because `VariantProps` makes them all optional.
  Passing `null` skips the default and applies no class for that variant.
- When the caller must choose, leave out the default and require it in the type:

  ```tsx
  type BadgeVariants = VariantProps<typeof badge>;

  type BadgeProps = ComponentProps<"span"> &
    Omit<BadgeVariants, "status"> & { status: NonNullable<BadgeVariants["status"]> };
  ```

## Use theme tokens, not arbitrary values

Use the closest token instead of a value like `w-[10px]` or `text-[#9a948d]`. An
arbitrary value is out of reach of theme changes, and the next reader can't tell
whether it was deliberate. A pixel or two of difference is rarely worth it. In
Tailwind v4 a spacing token almost always exists: `w-2.5` is 10px and `w-13` is
52px.

Arbitrary values are fine when no token can express them:

- Computed values: `w-[min(22.5rem,calc(100vw-2.5rem))]`
- Runtime CSS variables: `translate-x-[var(--drawer-swipe-movement-x,0px)]`
- Lists with no utility: `transition-[opacity,translate]`

Arbitrary variants, such as `data-[slot=input]:`, are selectors, so this doesn't
apply to them. If the same off-scale value keeps appearing, add it to the theme
as a named token.
