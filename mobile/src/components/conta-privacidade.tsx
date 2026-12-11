import { useState } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { Alert } from "@/lib/alert";
import { useAuth } from "@/lib/auth";
import { absoluteUrl } from "@/lib/config";
import { goToEnvironments } from "@/components/environment-header";
import { garantirConsentimentoIa, recusarIa, TEXTO_CONSENTIMENTO_IA, useConsentimentoIa } from "@/lib/consentimento-ia";
import { Sheet } from "@/components/ui/sheet";
import { AppText, Button, TextField, Touchable } from "@/components/ui/primitives";
import { Icon } from "@/components/ui/icon";
import { colors, space } from "@/theme/tokens";

/**
 * Privacidade na tela Conta (App Store 5.1.1(v) e 5.1.2(i)):
 *  - a permissão para a Kally mandar dados à IA de outras empresas, que se dá e se retira aqui;
 *  - apagar a conta, com a senha de novo, explicando antes o que some;
 *  - o link para os termos de uso e a política de privacidade (App Store 5.1.1(i)). As páginas /termos e /privacidade
 *    do site precisam estar publicadas antes de mandar o app para a Apple.
 */

/** Linha com o estado da permissão. Tocar dá ou retira, sempre com o texto inteiro à vista. */
export function PermissaoIaRow() {
  const estado = useConsentimentoIa();
  const permitido = estado === "sim";
  const tocar = () => {
    if (!permitido) {
      garantirConsentimentoIa().catch(() => undefined);
      return;
    }
    Alert.alert("Retirar a permissão?", `${TEXTO_CONSENTIMENTO_IA}\n\nSem a permissão, a Kally para de responder até você permitir de novo. O que já foi enviado não volta.`, [
      { text: "Manter", style: "cancel" },
      { text: "Retirar", style: "destructive", onPress: () => void recusarIa() },
    ]);
  };
  return (
    <Touchable accessibilityRole="button" accessibilityLabel={`Envio à IA de outras empresas: ${permitido ? "permitido" : "não permitido"}`} onPress={tocar} pressScale={0.985} style={styles.row}>
      <View style={styles.icon}>
        <Icon name="globe" size={17} color={colors.muted} />
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <AppText variant="uiMedium">Kally e IA de outras empresas</AppText>
        <AppText variant="small" color={colors.faint}>
          {permitido ? "Permitido: o que você manda à Kally vai à OpenRouter (EUA). Toque para retirar." : "Não permitido: a Kally fica desligada. Toque para ler e permitir."}
        </AppText>
      </View>
      <AppText variant="small" color={permitido ? colors.violet300 : colors.faint}>{permitido ? "Sim" : "Não"}</AppText>
    </Touchable>
  );
}

/** Linha que abre os termos de uso e a política de privacidade no navegador. */
export function TermosPrivacidadeRow() {
  const abrir = () => {
    Alert.alert("Termos e privacidade", "Qual documento você quer abrir?", [
      { text: "Termos de uso", onPress: () => void Linking.openURL(absoluteUrl("/termos")) },
      { text: "Política de privacidade", onPress: () => void Linking.openURL(absoluteUrl("/privacidade")) },
      { text: "Cancelar", style: "cancel" },
    ]);
  };
  return (
    <Touchable accessibilityRole="button" accessibilityLabel="Termos de uso e política de privacidade" onPress={abrir} pressScale={0.985} style={styles.row}>
      <View style={styles.icon}>
        <Icon name="lock" size={17} color={colors.muted} />
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <AppText variant="uiMedium">Termos e privacidade</AppText>
        <AppText variant="small" color={colors.faint}>Termos de uso e política de privacidade do Minha Mente</AppText>
      </View>
    </Touchable>
  );
}

/** Botão "Apagar minha conta" e a folha que explica, pede a senha e apaga. */
export function ApagarConta() {
  const { user, deleteAccount } = useAuth();
  const [aberto, setAberto] = useState(false);
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [apagando, setApagando] = useState(false);
  if (!user) return null;
  // As contas do administrador e do leitor do site vêm do .env do servidor: não se apagam pelo app.
  if (user.legacyKind) return null;

  const fechar = () => {
    if (apagando) return;
    setAberto(false);
    setSenha("");
    setErro(null);
  };
  const apagar = async () => {
    if (!senha) {
      setErro("Digite sua senha.");
      return;
    }
    setApagando(true);
    setErro(null);
    try {
      await deleteAccount(senha);
      setAberto(false);
      goToEnvironments();
    } catch (cause) {
      setErro(cause instanceof Error ? cause.message : "Não consegui apagar a conta.");
    } finally {
      setApagando(false);
    }
  };

  return (
    <>
      <Button label="Apagar minha conta" icon="trash" variant="ghost" onPress={() => setAberto(true)} />
      <Sheet visible={aberto} onClose={fechar} keyboard>
        <View style={{ gap: space.md }}>
          <AppText variant="title">Apagar sua conta?</AppText>
          <AppText variant="body" color={colors.muted}>
            Isto não tem volta. Some de vez: sua conta ({user.username}), os pensamentos e artefatos que você criou, suas conversas,
            memórias e progresso com a Kally, sua base de documentos e o que você contou em “Como a Kally te conhece”.
          </AppText>
          <AppText variant="body" color={colors.muted}>
            Os ambientes que você criou: se só você participa, eles somem junto; se há outras pessoas, passam para a de papel
            mais alto (e, no empate, a mais antiga). As versões que você escreveu em artefatos de outras pessoas ficam, sem o seu nome.
          </AppText>
          <TextField
            label="Sua senha, para confirmar"
            value={senha}
            onChangeText={setSenha}
            error={erro ?? undefined}
            secureTextEntry
            autoComplete="current-password"
            textContentType="password"
            maxLength={1024}
            onSubmitEditing={() => void apagar()}
          />
          <Button label="Apagar minha conta de vez" icon="trash" variant="danger" loading={apagando} onPress={() => void apagar()} />
          <Button label="Cancelar" variant="secondary" disabled={apagando} onPress={fechar} />
        </View>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.md, paddingVertical: space.md, minHeight: 56 },
  icon: { width: 36, height: 36, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.04)", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.lineStrong },
});
