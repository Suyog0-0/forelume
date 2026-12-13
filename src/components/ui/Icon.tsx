import type { SVGProps } from "react";
import AppIcon, { type AppIconName } from "../icons/AppIcon";

export type IconName = AppIconName;

type IconProps = SVGProps<SVGSVGElement> & { name: IconName; size?: number; label?: string };

export default function Icon(props: IconProps) {
  return <AppIcon {...props} />;
}
