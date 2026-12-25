import { Menu } from "@base-ui/react/menu";
import { Check, ChevronDown } from "lucide-react";
import type { RefObject } from "react";

export function ChoiceMenu({
  label,
  items,
  value,
  choose,
  container,
  disabled,
}: {
  label: string;
  items: readonly { key: string; label: string; hint?: string }[];
  value: string;
  choose: (key: string) => void;
  container: RefObject<HTMLDialogElement | null>;
  disabled?: boolean;
}) {
  const selected = items.find((item) => item.key === value)?.label;
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger
        type="button"
        className="choice-trigger"
        aria-label={label}
        aria-description={selected}
        disabled={disabled}
      >
        <span>{selected}</span>
        <ChevronDown size={14} />
      </Menu.Trigger>
      <Menu.Portal container={container} className="choice-root">
        <Menu.Positioner sideOffset={5} align="end" className="choice-position" positionMethod="fixed">
          <Menu.Popup className="choice-popup">
            {items.map((item) => (
              <Menu.Item key={item.key} label={item.label} onClick={() => choose(item.key)}>
                <span>
                  {item.label}
                  {item.hint && <small>{item.hint}</small>}
                </span>
                {value === item.key && <Check size={15} />}
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
