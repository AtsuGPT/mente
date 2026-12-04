# CPF: instala o Claude Productivity Framework em ~/.claude no início de toda sessão (fonte: repositório público AtsuGPT/mente)
d=$(mktemp -d)
if git clone -q --depth 1 --filter=blob:none --sparse ${CPF_BRANCH:+-b "$CPF_BRANCH"} https://github.com/AtsuGPT/mente "$d/m" && git -C "$d/m" sparse-checkout set .claude; then
  node "$d/m/.claude/cpf/scripts/cpf.mjs" install-global || echo "CPF: instalação falhou; a sessão segue sem o CPF global"
else
  echo "CPF: não foi possível baixar o repositório; a sessão segue sem o CPF global"
fi
rm -rf "$d"
true
