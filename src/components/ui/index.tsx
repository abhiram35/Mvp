// Vinq UI kit. Every component reads the active theme (Protocol / Defuse / Ronin / custom), so
// screens built from these switch colours and fonts instantly when the player changes theme.
// Feature code should compose these instead of styling raw React Native views.
// Design rules (the clean "Night" language: one calm layout for every theme): docs/DESIGN_SYSTEM.md.
//
// This file is a barrel: each component group lives in its own file next to it.
// Notch, CornerMark, AccentRule, AngledEdge, PanelFrame and ScreenTexture are retired decoration:
// they stay exported so old imports compile, and render nothing.
export { CornerMark, displayLineHeight, Notch, Text, textStyle, type IconName, type TextVariant } from './base';
export { AccentRule, AngledEdge, Badge, Dot, GlyphTile, GradientFill, Kicker } from './decor';
export { ListRow, SectionHeader, type ListRowProps } from './rows';
export { SegmentedControl, type SegmentOption } from './SegmentedControl';
export { IconButton, Screen, ScreenHeader } from './Screen';
export { Button } from './Button';
export { TextField } from './TextField';
export { Toggle } from './Toggle';
export { SelectField, type SelectOption } from './SelectField';
export { MultiSelectField } from './MultiSelectField';
export { Card } from './Card';
export { PanelFrame } from './PanelFrame';
export { ScreenTexture } from './Texture';
export { Avatar } from './Avatar';
export { LevelRing, ringProgress } from './LevelRing';
export { Chip, ChipRow } from './Chip';
export { LiveDot, SegmentBar, Stat } from './Stat';
export { Crest, VinqMark, Wordmark } from './Brand';
export { EmptyState, ErrorState, HudLoader, LoadingState } from './States';
export { Divider } from './Divider';
export { HeaderStage, StageLights } from './StageLights';
