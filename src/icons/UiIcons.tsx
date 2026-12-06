import type { ReactNode, SVGProps } from 'react';

export interface UiIconProps
  extends Omit<SVGProps<SVGSVGElement>, 'children' | 'direction'> {
  size?: number | string;
  strokeWidth?: number;
  decorative?: boolean;
  title?: string;
}

function SvgIconFrame({
  size = 18,
  strokeWidth = 1.9,
  decorative = true,
  title,
  className = '',
  children,
  ...rest
}: UiIconProps & { children: ReactNode }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden={decorative && !title ? true : undefined}
      role={decorative && !title ? undefined : 'img'}
      className={`inline-block shrink-0 ${className}`.trim()}
      {...rest}
    >
      {title ? <title>{title}</title> : null}
      {children}
    </svg>
  );
}

export function SearchIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.5 15.5L21 21" />
    </SvgIconFrame>
  );
}

export function FilterIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <path d="M3 5H21L14.5 13V19L9.5 21V13L3 5Z" />
    </SvgIconFrame>
  );
}

export interface PinIconProps extends UiIconProps {
  filled?: boolean;
}

export function PinIcon({ filled = false, ...props }: PinIconProps) {
  return (
    <SvgIconFrame {...props}>
      <path
        d="M9 3H15L14 9L18 12.5V14.5H13V21L12 22L11 21V14.5H6V12.5L10 9L9 3Z"
        fill={filled ? 'currentColor' : 'none'}
      />
    </SvgIconFrame>
  );
}

export function BanIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M5.7 5.7L18.3 18.3" />
    </SvgIconFrame>
  );
}

export function CheckIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <path d="M4.5 12.5L9.5 17.5L19.5 6.5" />
    </SvgIconFrame>
  );
}

export function ResetIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <path d="M4 11A8 8 0 1 1 6.3 17.6" />
      <path d="M4 4V11H11" />
    </SvgIconFrame>
  );
}

export function WarningIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <path d="M12 3L21.5 20H2.5L12 3Z" />
      <path d="M12 9.5V14" />
      <path d="M12 17H12.01" />
    </SvgIconFrame>
  );
}

export function ConflictDiffIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <circle cx="6.5" cy="6.5" r="2.5" />
      <circle cx="17.5" cy="17.5" r="2.5" />
      <path d="M6.5 9V18" />
      <path d="M14 6.5H17.5V15" />
      <path d="M15.5 4.5L13.5 6.5L15.5 8.5" />
    </SvgIconFrame>
  );
}

export function SunIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5V5" />
      <path d="M12 19V21.5" />
      <path d="M5.3 5.3L7.1 7.1" />
      <path d="M16.9 16.9L18.7 18.7" />
      <path d="M2.5 12H5" />
      <path d="M19 12H21.5" />
      <path d="M5.3 18.7L7.1 16.9" />
      <path d="M16.9 7.1L18.7 5.3" />
    </SvgIconFrame>
  );
}

export function MoonIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <path d="M20.2 14.5A8.5 8.5 0 0 1 9.5 3.8A8.5 8.5 0 1 0 20.2 14.5Z" />
    </SvgIconFrame>
  );
}

export function MonitorIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <rect x="3" y="4" width="18" height="12.5" />
      <path d="M8.5 20.5H15.5" />
      <path d="M12 16.5V20.5" />
    </SvgIconFrame>
  );
}

export function SyncIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <path d="M4.5 11A7.5 7.5 0 0 1 17.3 6.7L19.5 9" />
      <path d="M19.5 4.5V9H15" />
      <path d="M19.5 13A7.5 7.5 0 0 1 6.7 17.3L4.5 15" />
      <path d="M4.5 19.5V15H9" />
    </SvgIconFrame>
  );
}

export function CloudCheckIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <path d="M6.5 18H18A4 4 0 0 0 18.7 10.1A5.5 5.5 0 0 0 8.1 8.6A4.5 4.5 0 0 0 6.5 18Z" />
      <path d="M9.5 13.2L11.5 15.2L15.2 11.2" />
    </SvgIconFrame>
  );
}

export function CloudOffIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <path d="M8.5 18H17.5" />
      <path d="M6.5 18A4.5 4.5 0 0 1 7.8 9.2" />
      <path d="M11 6.2A5.5 5.5 0 0 1 18.7 10.1A4 4 0 0 1 20.5 16" />
      <path d="M3.5 3.5L20.5 20.5" />
    </SvgIconFrame>
  );
}

export interface ChevronIconProps extends UiIconProps {
  direction?: 'up' | 'down' | 'left' | 'right';
}

export function ChevronIcon({ direction = 'down', ...props }: ChevronIconProps) {
  const pathMap: Record<NonNullable<ChevronIconProps['direction']>, string> = {
    down: 'M6 9L12 15L18 9',
    up: 'M6 15L12 9L18 15',
    left: 'M15 6L9 12L15 18',
    right: 'M9 6L15 12L9 18',
  };

  return (
    <SvgIconFrame {...props}>
      <path d={pathMap[direction]} />
    </SvgIconFrame>
  );
}

export function ChevronDownIcon(props: UiIconProps) {
  return <ChevronIcon direction="down" {...props} />;
}

export function ChevronUpIcon(props: UiIconProps) {
  return <ChevronIcon direction="up" {...props} />;
}

export function ChevronLeftIcon(props: UiIconProps) {
  return <ChevronIcon direction="left" {...props} />;
}

export function ChevronRightIcon(props: UiIconProps) {
  return <ChevronIcon direction="right" {...props} />;
}

export function CloseIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <path d="M5.5 5.5L18.5 18.5" />
      <path d="M18.5 5.5L5.5 18.5" />
    </SvgIconFrame>
  );
}

export function PlusIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <path d="M12 4.5V19.5" />
      <path d="M4.5 12H19.5" />
    </SvgIconFrame>
  );
}

export function TrashIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <path d="M4 6.5H20" />
      <path d="M9 6.5V4H15V6.5" />
      <path d="M6.5 6.5L7.5 20H16.5L17.5 6.5" />
      <path d="M10.2 10.5V16.5" />
      <path d="M13.8 10.5V16.5" />
    </SvgIconFrame>
  );
}

export function CodeIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <path d="M8.5 7L3.5 12L8.5 17" />
      <path d="M15.5 7L20.5 12L15.5 17" />
      <path d="M13.5 5L10.5 19" />
    </SvgIconFrame>
  );
}

export function MathFormulaIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <path d="M18 5H6.5L12.5 12L6.5 19H18" />
    </SvgIconFrame>
  );
}

export function RosterIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <rect x="3.5" y="4" width="7" height="7" />
      <rect x="13.5" y="4" width="7" height="7" />
      <rect x="3.5" y="13.5" width="7" height="6.5" />
      <rect x="13.5" y="13.5" width="7" height="6.5" />
    </SvgIconFrame>
  );
}

export function TeamsIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <circle cx="12" cy="7" r="2.75" />
      <circle cx="5.5" cy="9.5" r="2.25" />
      <circle cx="18.5" cy="9.5" r="2.25" />
      <path d="M7.5 19.5V16.5C7.5 14.5 9.5 13.5 12 13.5C14.5 13.5 16.5 14.5 16.5 16.5V19.5" />
      <path d="M2.5 19.5V17.5C2.5 16 3.8 15.2 5.5 15.2" />
      <path d="M21.5 19.5V17.5C21.5 16 20.2 15.2 18.5 15.2" />
    </SvgIconFrame>
  );
}

export function EndgameIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <path d="M12 2.5L20.5 7.5V16.5L12 21.5L3.5 16.5V7.5L12 2.5Z" />
      <circle cx="12" cy="12" r="3" />
    </SvgIconFrame>
  );
}

export function WhoToBuildIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <path d="M4 17L9.5 11.5L13.5 15.5L20 8" />
      <path d="M14.5 8H20V13.5" />
    </SvgIconFrame>
  );
}

export function TierListIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <path d="M4 6H20" />
      <path d="M4 12H16" />
      <path d="M4 18H12" />
      <path d="M18 15L20 17L18 19" />
    </SvgIconFrame>
  );
}

export function SettingsIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <path d="M4 7H20" />
      <path d="M4 17H20" />
      <rect x="7" y="4.5" width="4" height="5" fill="var(--bg-surface, #14161D)" />
      <rect x="13" y="14.5" width="4" height="5" fill="var(--bg-surface, #14161D)" />
    </SvgIconFrame>
  );
}

export function SparklesIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <path d="M12 3L13.8 8.2L19 10L13.8 11.8L12 17L10.2 11.8L5 10L10.2 8.2L12 3Z" />
      <path d="M18.5 15.5L19.4 18L21.5 18.8L19.4 19.6L18.5 22L17.6 19.6L15.5 18.8L17.6 18L18.5 15.5Z" />
    </SvgIconFrame>
  );
}

export function InfoIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11V16.5" />
      <path d="M12 8H12.01" />
    </SvgIconFrame>
  );
}

export function EditIcon(props: UiIconProps) {
  return (
    <SvgIconFrame {...props}>
      <path d="M14.5 4.5L19.5 9.5L8.5 20.5H3.5V15.5L14.5 4.5Z" />
      <path d="M12.5 6.5L17.5 11.5" />
    </SvgIconFrame>
  );
}

export const UI_ICON_NAMES = [
  'search',
  'filter',
  'pin',
  'ban',
  'check',
  'reset',
  'warning',
  'conflictDiff',
  'sun',
  'moon',
  'monitor',
  'sync',
  'cloudCheck',
  'cloudOff',
  'chevron',
  'close',
  'plus',
  'trash',
  'code',
  'mathFormula',
  'roster',
  'teams',
  'endgame',
  'whoToBuild',
  'tierList',
  'settings',
  'sparkles',
  'info',
  'edit',
] as const;

export type UiIconName = (typeof UI_ICON_NAMES)[number];
