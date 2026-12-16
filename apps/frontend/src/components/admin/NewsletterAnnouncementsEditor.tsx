import { useEffect } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Bold, Italic, Link2, List, Underline } from 'lucide-react'

interface Props {
  value: string
  onChange: (html: string) => void
}

export function NewsletterAnnouncementsEditor({ value, onChange }: Props) {
  const editor = useEditor({
    content: value,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1] },
        link: { openOnClick: false, defaultProtocol: 'https' },
        codeBlock: false,
        horizontalRule: false,
        trailingNode: false,
      }),
    ],
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-labelledby': 'announcements-label',
        'aria-describedby': 'announcements-help',
        class:
          'min-h-36 px-5 py-4 text-base leading-relaxed outline-none [&_h1]:text-lg [&_h1]:font-bold [&_h1]:underline [&_h1]:mt-3 [&_h1:first-child]:mt-0 [&_a]:underline [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-6 [&_ol]:pl-6',
      },
    },
    onUpdate: ({ editor }) => onChange(editor.isEmpty ? '' : editor.getHTML()),
    shouldRerenderOnTransaction: true,
  })

  useEffect(() => {
    if (editor && value !== (editor.isEmpty ? '' : editor.getHTML())) {
      editor.commands.setContent(value, { emitUpdate: false })
    }
  }, [editor, value])

  if (!editor) return null

  const editLink = () => {
    const href = window
      .prompt('輸入連結網址，留空可移除連結', editor.getAttributes('link').href ?? 'https://')
      ?.trim()
    if (href === undefined) return
    const chain = editor.chain().focus().extendMarkRange('link')
    if (!href) chain.unsetLink().run()
    else if (/^(https?:\/\/|mailto:|tel:)/i.test(href)) chain.setLink({ href }).run()
    else window.alert('請輸入完整網址，例如 https://example.com')
  }
  const tools = [
    {
      label: 'H1 公告',
      icon: 'H1',
      active: editor.isActive('heading'),
      run: () => editor.chain().focus().toggleHeading({ level: 1 }).run(),
    },
    {
      label: '內文',
      icon: '內文',
      active: editor.isActive('paragraph'),
      run: () => editor.chain().focus().setParagraph().run(),
    },
    {
      label: '粗體',
      icon: <Bold size={16} />,
      active: editor.isActive('bold'),
      run: () => editor.chain().focus().toggleBold().run(),
    },
    {
      label: '斜體',
      icon: <Italic size={16} />,
      active: editor.isActive('italic'),
      run: () => editor.chain().focus().toggleItalic().run(),
    },
    {
      label: '底線',
      icon: <Underline size={16} />,
      active: editor.isActive('underline'),
      run: () => editor.chain().focus().toggleUnderline().run(),
    },
    {
      label: '項目清單',
      icon: <List size={16} />,
      active: editor.isActive('bulletList'),
      run: () => editor.chain().focus().toggleBulletList().run(),
    },
    { label: '連結', icon: <Link2 size={16} />, active: editor.isActive('link'), run: editLink },
  ]

  return (
    <section className="text-waldorf-clay-700">
      <h3 id="announcements-label" className="text-sm font-semibold">
        本週重要事情佈達
      </h3>
      <p id="announcements-help" className="mt-1 mb-3 text-sm text-waldorf-clay-500">
        每則公告用 H1 輸入標題，按 Enter 接著寫內文。郵件會自動加上圓點和底線。留空即可隱藏此區。
      </p>
      <div className="overflow-hidden rounded-xl border border-waldorf-cream-300 bg-white focus-within:ring-2 focus-within:ring-waldorf-sage-300">
        <div
          role="group"
          aria-label="公告格式"
          className="flex flex-wrap gap-1 border-b border-waldorf-cream-200 bg-waldorf-cream-50 p-2"
        >
          {tools.map(({ label, icon, active, run }) => (
            <button
              key={label}
              type="button"
              aria-label={label}
              title={label}
              aria-pressed={active}
              onMouseDown={(event) => event.preventDefault()}
              onClick={run}
              className="flex h-9 min-w-9 items-center justify-center rounded-lg px-2 text-sm font-semibold hover:bg-waldorf-cream-200 aria-pressed:bg-waldorf-sage-100 aria-pressed:text-waldorf-sage-800"
            >
              {icon}
            </button>
          ))}
        </div>
        <EditorContent editor={editor} />
      </div>
    </section>
  )
}
