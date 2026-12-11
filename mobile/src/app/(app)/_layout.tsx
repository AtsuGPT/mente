import { Stack } from "expo-router";
import { useCurrentEnvironment } from "@/lib/environment";
import { screenLayout, stackOptions } from "../_layout";

/**
 * Telas de dentro de um ambiente. As de gestão só existem para quem tem a permissão
 * correspondente; o servidor confere de novo a cada requisição.
 */
export default function EnvironmentStack() {
  const { permissions } = useCurrentEnvironment();
  const canWrite = permissions.publish || permissions.manageContent;

  return (
    <Stack screenOptions={stackOptions} screenLayout={screenLayout}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="post/[slug]" options={{ title: "" }} />
      <Stack.Screen name="categoria/[slug]" options={{ title: "" }} />
      <Stack.Screen name="pastas" options={{ title: "Pastas" }} />
      <Stack.Screen name="conhecimento" options={{ title: "Mapa de conhecimento" }} />
      <Stack.Screen name="base" options={{ title: "Base de documentos" }} />
      <Stack.Screen name="kally-perfil" options={{ title: "Como a Kally te conhece" }} />
      <Stack.Screen name="kally-painel" options={{ title: "Kally" }} />
      <Stack.Screen name="aparencia" options={{ title: "Aparência" }} />
      <Stack.Screen name="kally-espaco" options={{ title: "Espaço da Kally" }} />
      <Stack.Screen name="sobre" options={{ title: "Sobre" }} />
      <Stack.Screen name="bloqueios" options={{ title: "Pessoas bloqueadas" }} />
      <Stack.Screen name="denuncias" options={{ title: "Denúncias" }} />
      {/* Artefato: ver vale para quem vê o ambiente; criar, editar e apagar são conferidos na tela e no servidor. */}
      <Stack.Screen name="artefato/[id]" options={{ title: "Artefato" }} />
      <Stack.Screen name="painel/participantes" options={{ title: "Participantes" }} />
      <Stack.Screen name="painel/integracoes" options={{ title: "Integrações" }} />
      <Stack.Protected guard={canWrite}>
        <Stack.Screen name="painel/index" options={{ title: "Pensamentos" }} />
        {/* O editor sobe de baixo (como uma folha para escrever) e desce ao voltar; o rascunho vindo da Kally entra junto. */}
        <Stack.Screen name="editor/[id]" options={{ title: "", gestureEnabled: false, animation: "slide_from_bottom" }} />
      </Stack.Protected>
      <Stack.Protected guard={permissions.manageContent}>
        <Stack.Screen name="painel/categorias" options={{ title: "Categorias" }} />
      </Stack.Protected>
      <Stack.Protected guard={permissions.manageSettings}>
        <Stack.Screen name="painel/configuracoes" options={{ title: "Configurações do ambiente" }} />
      </Stack.Protected>
    </Stack>
  );
}
