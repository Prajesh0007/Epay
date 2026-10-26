---
name: Kinetic Infrastructure
colors:
  surface: '#f8f9ff'
  surface-dim: '#cbdbf5'
  surface-bright: '#f8f9ff'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#eff4ff'
  surface-container: '#e5eeff'
  surface-container-high: '#dce9ff'
  surface-container-highest: '#d3e4fe'
  on-surface: '#0b1c30'
  on-surface-variant: '#45464d'
  inverse-surface: '#213145'
  inverse-on-surface: '#eaf1ff'
  outline: '#76777d'
  outline-variant: '#c6c6cd'
  surface-tint: '#565e74'
  primary: '#000000'
  on-primary: '#ffffff'
  primary-container: '#131b2e'
  on-primary-container: '#7c839b'
  inverse-primary: '#bec6e0'
  secondary: '#0058be'
  on-secondary: '#ffffff'
  secondary-container: '#2170e4'
  on-secondary-container: '#fefcff'
  tertiary: '#000000'
  on-tertiary: '#ffffff'
  tertiary-container: '#002113'
  on-tertiary-container: '#009668'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#dae2fd'
  primary-fixed-dim: '#bec6e0'
  on-primary-fixed: '#131b2e'
  on-primary-fixed-variant: '#3f465c'
  secondary-fixed: '#d8e2ff'
  secondary-fixed-dim: '#adc6ff'
  on-secondary-fixed: '#001a42'
  on-secondary-fixed-variant: '#004395'
  tertiary-fixed: '#6ffbbe'
  tertiary-fixed-dim: '#4edea3'
  on-tertiary-fixed: '#002113'
  on-tertiary-fixed-variant: '#005236'
  background: '#f8f9ff'
  on-background: '#0b1c30'
  surface-variant: '#d3e4fe'
typography:
  display-lg:
    fontFamily: Inter
    fontSize: 48px
    fontWeight: '700'
    lineHeight: 56px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Inter
    fontSize: 32px
    fontWeight: '600'
    lineHeight: 40px
    letterSpacing: -0.01em
  headline-lg-mobile:
    fontFamily: Inter
    fontSize: 24px
    fontWeight: '600'
    lineHeight: 32px
  headline-md:
    fontFamily: Inter
    fontSize: 24px
    fontWeight: '600'
    lineHeight: 32px
  body-lg:
    fontFamily: Inter
    fontSize: 18px
    fontWeight: '400'
    lineHeight: 28px
  body-md:
    fontFamily: Inter
    fontSize: 16px
    fontWeight: '400'
    lineHeight: 24px
  body-sm:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 20px
  label-md:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: '600'
    lineHeight: 16px
    letterSpacing: 0.05em
  code-sm:
    fontFamily: JetBrains Mono
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 20px
rounded:
  sm: 0.125rem
  DEFAULT: 0.25rem
  md: 0.375rem
  lg: 0.5rem
  xl: 0.75rem
  full: 9999px
spacing:
  base: 4px
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 40px
  gutter: 24px
  margin-mobile: 16px
  margin-desktop: 32px
  max-width: 1440px
---

## Brand & Style

This design system is engineered for high-stakes financial operations where clarity, speed, and reliability are paramount. The brand personality is authoritative yet approachable, reflecting a developer-first philosophy that prioritizes data integrity and system transparency.

The design style is **Corporate / Modern Minimalism**. It avoids decorative flourishes in favor of functional aesthetics:
- **Functional Whitespace:** Layouts utilize generous spacing to prevent cognitive overload in high-density data environments.
- **Precision Engineering:** Every element is aligned to a strict grid, evoking a sense of stability and technical excellence.
- **Subtle Layering:** Depth is communicated through tonal shifts and hairline strokes rather than heavy shadows, maintaining a "light" feel despite the complexity of the information.
- **High Information Density:** Components are optimized for readability at scale, ensuring that payment logs, API keys, and transaction metrics are the primary focus.

## Colors

The palette is rooted in "Trust Blues." The **Primary (#0F172A)** provides the structural weight and authoritative presence required for financial institutions. The **Secondary Tech Blue (#3B82F6)** acts as the primary action color, guiding users toward conversions and critical configurations.

- **Semantic Logic:** Success states use Emerald (#10B981) to signify settled transactions. Warnings and Errors use Amber and Crimson respectively, ensuring immediate visual triage of network or payment issues.
- **Surface Strategy:** We utilize a "Paper on Slate" approach. The main background is pure white, while secondary containers and code blocks use subtle grays (#F8FAFC) to create logical grouping without adding visual weight.
- **Accessibility:** All text-on-background combinations must maintain a minimum contrast ratio of 4.5:1 for standard text and 3:1 for large text.

## Typography

This design system employs **Inter** for its exceptional legibility and neutral tone, which is critical for rendering financial figures and complex labels. To support the developer-friendly nature of the gateway, **JetBrains Mono** is introduced for technical strings, API endpoints, and transaction IDs.

- **Numerical Clarity:** Inter's tabular lining figures should be enabled for all data tables to ensure that currency amounts align vertically for easier comparison.
- **Hierarchy:** Use bold weights (600-700) sparingly for section headers. The primary body text (14px-16px) is designed for prolonged reading in documentation and dashboard environments.
- **Monospaced Utility:** Any data that needs to be copied (API keys, IDs, JSON snippets) must use the `code-sm` style to distinguish it from instructional text.

## Layout & Spacing

The layout follows a **Fixed-Fluid Hybrid** model. While the content is contained within a 1440px max-width on desktop to prevent eye strain, internal components like data tables and graphs expand fluidly to utilize the horizontal real estate.

- **The 4px Grid:** All margins and paddings are increments of 4px, ensuring a consistent rhythm.
- **Breakpoints:**
  - **Desktop (1280px+):** 12-column grid, 24px gutter, 32px side margins.
  - **Tablet (768px - 1279px):** 8-column grid, 16px gutter, 24px side margins.
  - **Mobile (Up to 767px):** 4-column grid, 12px gutter, 16px side margins.
- **High-Density Mode:** For data-intensive views (e.g., Transaction Logs), vertical padding is reduced from `md` (16px) to `sm` (8px) to increase the "at-a-glance" information volume.

## Elevation & Depth

To maintain a clean, professional aesthetic, this design system uses **Tonal Layers** and **Soft Hairlines** rather than dramatic shadows. Depth is used only to indicate interactivity or functional separation.

- **Level 0 (Base):** The #FFFFFF background.
- **Level 1 (Surface):** Subtle #F8FAFC containers with a 1px #E2E8F0 border. This is the default state for dashboard widgets and cards.
- **Level 2 (Hover/Overlay):** When an element is interacted with or elevated (like a dropdown or modal), a very soft, diffused shadow is applied: `0px 4px 12px rgba(15, 23, 42, 0.08)`.
- **Contrast Outlines:** Buttons and form inputs use a 1px solid border to define their boundaries clearly, ensuring they are never lost against the white background.

## Shapes

The shape language is **Soft (0.25rem)**. This slight rounding takes the edge off the "brutal" corporate aesthetic without feeling overly consumer-facing or playful.

- **Standard Elements:** Buttons, Input fields, and Chips use a 4px (0.25rem) radius.
- **Large Containers:** Dashboard cards and modals use 8px (0.5rem) to provide a clearer visual distinction between the page structure and the content.
- **Indicator Elements:** Status dots (Success/Warning) and avatar placeholders are fully circular to provide a soft contrast to the otherwise rectangular grid.

## Components

- **Buttons:** 
  - *Primary:* Solid #3B82F6 with white text. 
  - *Secondary:* Ghost style with #E2E8F0 border and #0F172A text. 
  - *Critical:* Solid #EF4444 for destructive actions like "Refund" or "Deactivate."
- **Data Tables:** These are the core of the system. Use "Zebra-striping" on hover only. Columns should be sortable with clear 12px label-font headers in #64748B.
- **Status Chips:** High-contrast background tints with darker text (e.g., Success = Light Green BG with Dark Green Text). This ensures the status is readable even at small sizes.
- **Input Fields:** 1px #E2E8F0 border, turning #3B82F6 on focus. Use JetBrains Mono for inputs that require technical precision (e.g., Meta-data, ID search).
- **KPI Cards:** Prominent `headline-md` for the main figure (e.g., Total Volume), with a small sparkline or percentage indicator for trend direction.
- **Code Blocks:** Dark-mode containers (#0F172A) even in light-mode UI to clearly separate technical documentation from the administrative interface.