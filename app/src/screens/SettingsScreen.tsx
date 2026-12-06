import { useState } from "react";
import { View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { SettingsStackParamList } from "../navigation/SettingsStack";
import { useAuth } from "../auth/AuthContext";
import { usePersistedColorScheme, type AppColorScheme } from "../theme/colorScheme";
import { Screen, Text, Button, Badge, Card, Tabs, ConfirmDialog } from "../ui";

type Props = NativeStackScreenProps<SettingsStackParamList, "SettingsHome">;

const THEME_TABS: { key: AppColorScheme; label: string }[] = [
  { key: "light", label: "Light" },
  { key: "dark", label: "Dark" },
];

export function SettingsScreen({ navigation }: Props) {
  const { user, logout, deleteAccount } = useAuth();
  const { colorScheme, setColorScheme } = usePersistedColorScheme();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleDeleteAccount() {
    setConfirmingDelete(false);
    setDeleting(true);
    setDeleteError(null);
    try {
      // On success the session is cleared and the app returns to the login screen.
      await deleteAccount();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "Couldn't delete your account");
      setDeleting(false);
    }
  }

  return (
    <Screen edges={["bottom"]} scroll>
      <Text variant="title">Settings</Text>
      <Card className="gap-2">
        <Text variant="heading">{user?.name}</Text>
        <Text variant="muted">{user?.email}</Text>
        <View className="flex-row items-center gap-2">
          <Text variant="body">{user?.organizationName ?? "Organization"}</Text>
          {user?.role ? <Badge label={user.role} tone="primary" /> : null}
        </View>
      </Card>
      <Card className="gap-2">
        <Text variant="label">Appearance</Text>
        <Tabs tabs={THEME_TABS} activeKey={colorScheme} onChange={(key) => setColorScheme(key as AppColorScheme)} />
      </Card>
      {user?.role === "ADMIN" ? <Button title="Manage Team" variant="secondary" onPress={() => navigation.navigate("Team")} /> : null}
      {user?.role === "ADMIN" ? <Button title="Manage Locations" variant="secondary" onPress={() => navigation.navigate("Locations")} /> : null}
      <Button title="Log out" variant="danger" onPress={logout} />
      {/* Required for App Store apps that let people create accounts (guideline 5.1.1(v)). */}
      <Button title="Delete account" variant="ghost" onPress={() => setConfirmingDelete(true)} loading={deleting} />
      {deleteError ? <Text className="text-danger-600">{deleteError}</Text> : null}
      <ConfirmDialog
        visible={confirmingDelete}
        title="Delete your account?"
        message="This permanently erases your name, email and login. Repairs and notes you logged stay with your organization's fleet records, shown as from a deleted user. This can't be undone."
        confirmLabel="Delete account"
        onConfirm={handleDeleteAccount}
        onCancel={() => setConfirmingDelete(false)}
      />
    </Screen>
  );
}
