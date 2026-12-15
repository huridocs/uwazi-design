import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { PasswordStrength } from "../components/shared/PasswordStrength";
import { PasswordInput, SettingsField } from "../components/settings/SettingsField";
import { PASSWORD_POLICY, passwordLevels } from "../utils/passwordStrength";

/** How strong a new password reads: three segments and one line under the
 *  field. It advises and never blocks. The estimate is length first, against
 *  one number, the policy's minimum: the minimum or more reads Strong, the
 *  last third of the way to it Fair, anything shorter Weak. A short local list
 *  of the most common passwords and one repeated character read Weak at any
 *  minimum. It is not an entropy measure, a breach check or a composition
 *  rule. `minLength` here is a demo control; the app reads `PASSWORD_POLICY`. */
interface Args {
  value: string;
  minLength: number;
}

const NARROW = [(Story: () => JSX.Element) => <div className="max-w-[22rem]"><Story /></div>];

const meta = {
  title: "Shared/PasswordStrength",
  parameters: { layout: "padded" },
  args: { value: "", minLength: PASSWORD_POLICY.minLength },
  argTypes: {
    minLength: { control: { type: "range", min: 6, max: 24, step: 1 }, description: "The policy's minimum length" },
    value: { control: "text" },
  },
  render: ({ value, minLength }) => <PasswordStrength value={value} policy={{ minLength }} />,
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Under a field, live. */
export const Default: Story = {
  decorators: NARROW,
  render: ({ minLength }) => {
    const [value, setValue] = useState("river stone 42");
    return (
      <SettingsField label="New password" description={<PasswordStrength value={value} policy={{ minLength }} />}>
        <PasswordInput label="new password" autoComplete="new-password" value={value} onChange={(e) => setValue(e.target.value)} />
      </SettingsField>
    );
  },
};

/** Nothing typed: the guidance. */
export const Empty: Story = { decorators: NARROW };

const SAMPLES = ["", "abc12", "tide 42", "password", "aaaaaaaaaaaaaaaa", "river stone", "river stone 42", "correct horse battery staple"];

/** The same passwords at the minimums under discussion: 8 (OWASP ASVS L1),
 *  12, 15 (the issue's proposal) and 20. */
export const AllStates: Story = {
  render: () => (
    <div className="grid gap-x-8 gap-y-6 grid-cols-[repeat(auto-fill,minmax(16rem,1fr))]">
      {[8, 12, 15, 20].map((minLength) => {
        const at = passwordLevels({ minLength });
        return (
          <section key={minLength} aria-label={`Minimum ${minLength}`} className="flex flex-col gap-4">
            <h3 className="text-meta font-semibold uppercase tracking-wider text-ink-tertiary">
              Minimum {minLength} · Fair from {at.fair}
            </h3>
            {SAMPLES.map((v) => (
              <div key={v} className="flex flex-col gap-1">
                <code className="text-xs text-ink-secondary">{v ? `“${v}”` : "(empty)"}</code>
                <PasswordStrength value={v} policy={{ minLength }} />
              </div>
            ))}
          </section>
        );
      })}
    </div>
  ),
};
