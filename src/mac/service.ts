import type { Preferences } from "../ui/Preferences";
import type { UserPreset } from "../domain/userPresets";
export type MacState = Preferences & { pins: (UserPreset & {ribbonIcon?: string})[]; architecture: string; preferencesSaved?: boolean };
export async function localService<T>(name: string, value: object = {}): Promise<T> {
  const response = await fetch("/api/" + name, { method:"POST",
    headers: { "Content-Type":"application/json", "X-LiquidSlide":"1" }, body:JSON.stringify(value) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "LiquidSlide 本地服务无法完成操作。");
  return result as T;
}
