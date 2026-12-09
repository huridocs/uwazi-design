import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { PasswordStrength } from "../components/shared/PasswordStrength";
import { PasswordInput, SettingsField } from "../components/settings/SettingsField";

/** How strong a new password reads: three segments and one line under the
 *  field. It advises and never blocks. The estimate is length first (15 or
 *  more code points reads Strong, 8 to 14 Fair), with a short local list of
 *  the most common passwords and one repeated character marked Weak. It is
 *  not an entropy measure, a breach check or a composition rule. */
const meta = {
  title: "Shared/PasswordStrength",
  component: PasswordStrength,
  parameters: { layout: "padded" },
  decorators: [(Story) => <div className="max-w-[22rem]"><Story /></div>],
} satisfies Meta<typeof PasswordStrength>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Under a field, live. */
export const Default: Story = {
  args: { value: "" },
  render: () => {
    const [value, setValue] = useState("river stone 42");
    return (
      <SettingsField label="New password" description={<PasswordStrength value={value} />}>
        <PasswordInput label="new password" autoComplete="new-password" value={value} onChange={(e) => setValue(e.target.value)} />
      </SettingsField>
    );
  },
};

/** Nothing typed: the guidance. */
export const Empty: Story = { args: { value: "" } };

export const AllStates: Story = {
  args: { value: "" },
  render: () => (
    <div className="flex flex-col gap-5">
      {["", "abc12", "password", "aaaaaaaaaaaaaaaa", "river stone 42", "correct horse battery staple"].map((v) => (
        <PasswordStrength key={v} value={v} />
      ))}
    </div>
  ),
};
