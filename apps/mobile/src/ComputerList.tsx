import { Check } from "lucide-react-native";
import type { Computers } from "./computers";
import { Button, Card, ListRow } from "./components";
import { useTheme } from "./theme";

/** The computers and servers this phone is paired with. Tapping one shows its chats. */
export function ComputerList({ computers, onShow, onAdd }: {
  computers: Computers; onShow: (id: string) => void; onAdd: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <>
      <Card>
        {computers.all.map(({ pairing: { deviceId }, label }) => {
          const shown = deviceId === computers.active?.pairing.deviceId;
          return <ListRow key={deviceId} title={label} subtitle={shown ? "In use" : undefined}
            right={shown ? <Check size={20} color={tokens.accentInk} /> : undefined}
            accessibilityLabel={shown ? `${label}, in use` : `Switch to ${label}`} onPress={() => onShow(deviceId)} />;
        })}
      </Card>
      <Button label="Add a computer or server" variant="secondary" onPress={onAdd} />
    </>
  );
}
