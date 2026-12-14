// Menu unificado: acessibilidade da marcação e destinos/permissões preservados.
import { test, mock, before, after } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { installCommonMocks } from "./helpers/recepcao-actions-fake.ts";

let Menu: typeof import("@/components/ui/menu").Menu;
let MenuLink: typeof import("@/components/ui/menu").MenuLink;
let MenuButton: typeof import("@/components/ui/menu").MenuButton;
let RoleSwitcherMenu: typeof import("@/components/role-switcher-menu").RoleSwitcherMenu;
let NavGroupDropdown: typeof import("@/components/nav-group-dropdown").NavGroupDropdown;

before(async () => {
  installCommonMocks();
  mock.module("next/link", {
    defaultExport: function Link({ href, children, ...rest }: { href: string; children?: unknown }) {
      return createElement("a", { href, ...rest }, children as never);
    },
  });
  mock.module("next/navigation", { namedExports: { usePathname: () => "/supervisao/lista-espera" } });
  ({ Menu, MenuLink, MenuButton } = await import("@/components/ui/menu"));
  RoleSwitcherMenu = (await import("@/components/role-switcher-menu")).RoleSwitcherMenu;
  NavGroupDropdown = (await import("@/components/nav-group-dropdown")).NavGroupDropdown;
});
after(() => mock.reset());

test("fechado: gatilho tem aria-haspopup, aria-expanded=false, classe btn e nenhum painel", () => {
  const html = renderToStaticMarkup(createElement(Menu, { label: "Teste", trigger: "Abrir" }, createElement(MenuLink, { href: "/x" }, "X")));
  assert.match(html, /aria-haspopup="menu"/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /class="btn menu-trigger"/);
  assert.doesNotMatch(html, /role="menu"/);
});

test("aberto: painel com nome, itens com roving tabindex e gatilho expandido", () => {
  const html = renderToStaticMarkup(
    createElement(Menu, { label: "Teste", trigger: "Abrir", defaultOpen: true }, createElement(MenuLink, { href: "/x", current: true }, "X"), createElement(MenuButton, { tone: "danger" }, "Sair")),
  );
  assert.match(html, /aria-expanded="true"/);
  assert.match(html, /role="menu"[^>]*aria-label="Teste"|aria-label="Teste"[^>]*role="menu"/);
  assert.match(html, /role="menuitem"[^>]*tabindex="-1"|tabindex="-1"[^>]*role="menuitem"/);
  assert.match(html, /aria-current="page"/);
  assert.match(html, /menu-item--danger/);
});

test("seletor de módulos mantém os mesmos destinos", () => {
  const links = [
    { label: "Gestor", href: "/gestor" },
    { label: "Recepção", href: "/recepcao" },
  ];
  const html = renderToStaticMarkup(createElement(Menu, { label: "m", trigger: "t", defaultOpen: true }, ...links.map((l) => createElement(MenuLink, { key: l.href, href: l.href }, l.label))));
  for (const l of links) assert.match(html, new RegExp(`href="${l.href}"`));
  // Fechado, o seletor não expõe destinos (só abre por ação do operador).
  const closed = renderToStaticMarkup(createElement(RoleSwitcherMenu, { links }));
  assert.doesNotMatch(closed, /href=/);
  assert.match(closed, /aria-label="Alternar módulos do sistema"/);
});

test("grupo de navegação marca o gatilho como ativo quando um item está na rota", () => {
  const html = renderToStaticMarkup(
    createElement(NavGroupDropdown, {
      label: "Escala e rotina",
      links: [
        { key: "lista", label: "Lista de espera", href: "/supervisao/lista-espera" },
        { key: "reu", label: "Reuniões", href: "/supervisao/reunioes" },
      ],
    }),
  );
  assert.match(html, /menu-trigger menu-trigger--on-accent is-active/);
});
