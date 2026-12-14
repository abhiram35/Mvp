// Vinq UI kit. Every component reads the active theme (Protocol / Defuse / Ronin / custom),
// so screens built from these switch look instantly when the player changes theme.
// Feature code should compose these instead of styling raw React Native views.
// Design rules (tonal layers, no boxed borders, editorial headers): docs/DESIGN_SYSTEM.md.
//
// This file is a barrel: each component group lives in its own file next to it.
export { CornerMark, displayLineHeight, Notch, Text, textStyle, type IconName, type TextVariant } from './base';
export { AccentRule, AngledEdge, Badge, GlyphTile, GradientFill, Kicker } from './decor';
export { ListRow, SectionHeader, type ListRowProps } from './rows';
export { SegmentedControl, type SegmentOption } from './SegmentedControl';
export { Screen, ScreenHeader } from './Screen';
export { Button } from './Button';
export { TextField } from './TextField';
export { Card } from './Card';
export { PanelFrame } from './PanelFrame';
export { ScreenTexture } from './Texture';
export { Avatar } from './Avatar';
export { Chip, ChipRow } from './Chip';
export { LiveDot, SegmentBar, Stat } from './Stat';
export { Crest, VinqMark, Wordmark } from './Brand';
export { EmptyState, ErrorState, LoadingState } from './States';
export { Divider } from './Divider';
