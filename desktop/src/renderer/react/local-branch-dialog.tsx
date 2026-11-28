import { Button } from "@laneway/ui/kit/Button"
import { Text } from "@laneway/ui/kit/Content"
import { Dialog, Heading } from "@laneway/ui/kit/Dialog"
import { Form } from "@laneway/ui/kit/Form"
import { Modal } from "@laneway/ui/kit/Modal"
import { Select, SelectItem } from "@laneway/ui/kit/Select"
import { TextArea, TextField } from "@laneway/ui/kit/TextField"
import { useState } from "react"
import { DialogHeader } from "./dialog-header"
import { FormError } from "./form-error"
import type { BranchCheckout, LocalBranches } from "./local-branches"
import { useSnapshot } from "./use-snapshot"

let titles = { "branch-create": "Create branch", "branch-rename": "Rename branch", "tag-create": "Create tag" }
let submits = { "branch-create": "Create branch", "branch-rename": "Rename", "tag-create": "Create tag" }

// A worktree's option is keyed by its path, which is absolute, so it can't be taken for the other two.
function checkoutKey(checkout: BranchCheckout) {
    return checkout.kind == "worktree" ? checkout.path : checkout.kind
}

function checkoutChoice(key: string): BranchCheckout {
    return key == "new" || key == "none" ? { kind: key } : { kind: "worktree", path: key }
}

/**
 * Creating or renaming a local branch, or creating a tag; Escape and Cancel wait while Git runs. A new branch checks
 * out in the Main Worktree unless another worktree, a new one, or none is chosen.
 */
export function LocalBranchDialog({ branches }: { branches: LocalBranches }) {
    let { dialog: open, busy, error } = useSnapshot(branches)
    // The closing dialog keeps its content while it animates away.
    let [last, setLast] = useState(open)
    if (open && open != last)
        setLast(open)
    let dialog = open ?? last
    return (
        <Modal isOpen={open != undefined} onOpenChange={open => open || branches.close()}>
            <Dialog className="react-aria-Dialog branch-dialog">
                {dialog && (
                    <Form
                        className="react-aria-Form entry-form"
                        onSubmit={event => {
                            event.preventDefault()
                            void branches.submit()
                        }}
                    >
                        <DialogHeader isDismissDisabled={busy}>
                            <Heading slot="title">{titles[dialog.action]}</Heading>
                        </DialogHeader>
                        <TextField
                            label={dialog.action == "tag-create" ? "Tag name" : "Branch name"}
                            description={dialog.action == "tag-create" && dialog.remote ? `Also created on ${dialog.remote}.` : undefined}
                            value={dialog.name}
                            onChange={branches.setName}
                            isDisabled={busy}
                            autoComplete="off"
                            spellCheck="false"
                            autoFocus
                        />
                        {dialog.action == "branch-create" && (
                            <Select
                                label="Check out in"
                                selectedKey={checkoutKey(dialog.checkout)}
                                onSelectionChange={key => key != null && branches.setCheckout(checkoutChoice(String(key)))}
                                isDisabled={busy}
                            >
                                {dialog.worktrees.map(worktree => (
                                    <SelectItem key={worktree.path} id={worktree.path} textValue={worktree.label} isDisabled={worktree.missing}>
                                        <Text slot="label">{worktree.label}</Text>
                                        <Text slot="description">{worktree.path}</Text>
                                    </SelectItem>
                                ))}
                                <SelectItem id="new">New worktree</SelectItem>
                                <SelectItem id="none">Don't check out</SelectItem>
                            </Select>
                        )}
                        {dialog.action == "tag-create" && (
                            <TextArea
                                label="Message"
                                description="Optional. A tag with a message is annotated."
                                value={dialog.message}
                                onChange={branches.setMessage}
                                isDisabled={busy}
                            />
                        )}
                        <FormError message={error} />
                        <div className="dialog-actions">
                            <Button variant="secondary" isDisabled={busy} onPress={branches.close}>Cancel</Button>
                            <Button type="submit" variant="accent" isDisabled={busy || dialog.name.trim() == ""}>{submits[dialog.action]}</Button>
                        </div>
                    </Form>
                )}
            </Dialog>
        </Modal>
    )
}
