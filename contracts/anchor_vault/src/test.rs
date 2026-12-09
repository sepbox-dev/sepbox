use super::*;
use soroban_sdk::{
    testutils::{Address as _, Events as _, MockAuth, MockAuthInvoke},
    token::{Client as TokenClient, StellarAssetClient},
    BytesN, Env, IntoVal, Map, Symbol, Val, Vec,
};

fn setup_env() -> (Env, Address, Address, Address, Address, Address) {
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let operator = Address::generate(&env);
    let user = Address::generate(&env);
    let token_admin = Address::generate(&env);

    let sac = env.register_stellar_asset_contract_v2(token_admin);
    let token_id = sac.address();

    let vault_id = env.register(AnchorVaultContract, ());
    let client = AnchorVaultContractClient::new(&env, &vault_id);
    client.initialize(&admin, &operator, &token_id);

    (env, admin, operator, user, token_id, vault_id)
}

#[test]
fn test_initialize_prevents_reinitialization() {
    let (env, admin, operator, _, token_id, vault_id) = setup_env();
    let client = AnchorVaultContractClient::new(&env, &vault_id);

    let second = client.try_initialize(&admin, &operator, &token_id);
    assert!(matches!(second, Err(Ok(VaultError::AlreadyInitialized))));
}

#[test]
fn test_fund_and_settle_deposit_updates_balances_and_stats() {
    let (env, admin, _, user, token_id, vault_id) = setup_env();
    let client = AnchorVaultContractClient::new(&env, &vault_id);
    let sac_admin = StellarAssetClient::new(&env, &token_id);
    let token_client = TokenClient::new(&env, &token_id);

    sac_admin.mint(&admin, &1_000_0000000);
    let new_balance = client.fund_vault(&admin, &500_0000000);
    assert_eq!(new_balance, 500_0000000);

    let tx_id = BytesN::from_array(&env, &[7_u8; 32]);
    let record = client.settle_deposit(&tx_id, &user, &199_0000000, &1_0000000);

    assert_eq!(record.kind, SettlementKind::Deposit);
    assert_eq!(record.account, user);
    assert_eq!(record.amount, 199_0000000);
    assert_eq!(record.fee, 1_0000000);

    assert_eq!(token_client.balance(&user), 199_0000000);
    assert_eq!(token_client.balance(&vault_id), 301_0000000);

    let stored = client.get_settlement(&tx_id).expect("settlement record must persist");
    assert_eq!(stored, record);

    let stats = client.get_stats();
    assert_eq!(stats.vault_balance, 301_0000000);
    assert_eq!(stats.total_deposits, 199_0000000);
    assert_eq!(stats.total_fees, 1_0000000);
    assert!(!stats.paused);
}

#[test]
fn test_duplicate_deposit_settlement_is_rejected() {
    let (env, admin, _, user, token_id, vault_id) = setup_env();
    let client = AnchorVaultContractClient::new(&env, &vault_id);
    let sac_admin = StellarAssetClient::new(&env, &token_id);

    sac_admin.mint(&admin, &500_0000000);
    client.fund_vault(&admin, &500_0000000);

    let tx_id = BytesN::from_array(&env, &[42_u8; 32]);
    client.settle_deposit(&tx_id, &user, &100_0000000, &5000000);

    let duplicate = client.try_settle_deposit(&tx_id, &user, &100_0000000, &5000000);
    assert!(matches!(duplicate, Err(Ok(VaultError::DuplicateSettlement))));
}

#[test]
fn test_insufficient_liquidity_is_rejected() {
    let (env, _, _, user, _, vault_id) = setup_env();
    let client = AnchorVaultContractClient::new(&env, &vault_id);

    let tx_id = BytesN::from_array(&env, &[9_u8; 32]);
    let res = client.try_settle_deposit(&tx_id, &user, &50_0000000, &0);
    assert!(matches!(res, Err(Ok(VaultError::InsufficientLiquidity))));
}

#[test]
fn test_record_withdrawal_transfers_tokens_into_vault() {
    let (env, _, _, user, token_id, vault_id) = setup_env();
    let client = AnchorVaultContractClient::new(&env, &vault_id);
    let sac_admin = StellarAssetClient::new(&env, &token_id);
    let token_client = TokenClient::new(&env, &token_id);

    sac_admin.mint(&user, &300_0000000);

    let tx_id = BytesN::from_array(&env, &[11_u8; 32]);
    let record = client.record_withdrawal(&tx_id, &user, &100_0000000, &5000000);

    assert_eq!(record.kind, SettlementKind::Withdrawal);
    assert_eq!(token_client.balance(&user), 200_0000000);
    assert_eq!(token_client.balance(&vault_id), 100_0000000);

    let stats = client.get_stats();
    assert_eq!(stats.total_withdrawals, 100_0000000);
    assert_eq!(stats.total_fees, 5000000);

    let dup = client.try_record_withdrawal(&tx_id, &user, &100_0000000, &5000000);
    assert!(matches!(dup, Err(Ok(VaultError::DuplicateSettlement))));
}

#[test]
fn test_pause_circuit_breaker_blocks_settlements_until_unpaused() {
    let (env, admin, _, user, token_id, vault_id) = setup_env();
    let client = AnchorVaultContractClient::new(&env, &vault_id);
    let sac_admin = StellarAssetClient::new(&env, &token_id);

    sac_admin.mint(&admin, &200_0000000);
    client.fund_vault(&admin, &200_0000000);

    client.set_paused(&true);
    assert!(client.get_stats().paused);

    let tx_id = BytesN::from_array(&env, &[99_u8; 32]);
    let blocked = client.try_settle_deposit(&tx_id, &user, &50_0000000, &0);
    assert!(matches!(blocked, Err(Ok(VaultError::ContractPaused))));

    client.set_paused(&false);
    let settled = client.settle_deposit(&tx_id, &user, &50_0000000, &0);
    assert_eq!(settled.amount, 50_0000000);
}

#[test]
fn test_operator_rotation_updates_required_signer() {
    let (env, admin, _, user, token_id, vault_id) = setup_env();
    let client = AnchorVaultContractClient::new(&env, &vault_id);
    let sac_admin = StellarAssetClient::new(&env, &token_id);

    sac_admin.mint(&admin, &200_0000000);
    client.fund_vault(&admin, &200_0000000);

    let rotated_operator = Address::generate(&env);
    client.set_operator(&rotated_operator);

    let tx_id = BytesN::from_array(&env, &[77_u8; 32]);
    client.settle_deposit(&tx_id, &user, &25_0000000, &0);

    assert!(
        env.auths()
            .iter()
            .any(|(authorized_addr, _)| authorized_addr == &rotated_operator),
        "Rotated operator must be the required signer for settlement"
    );
}

/// Funds the vault with 500 tokens and accrues 3 tokens of fees via one settled deposit
/// (fee 1) and one recorded withdrawal (fee 2). Returns the vault balance afterwards.
fn accrue_fees(env: &Env, admin: &Address, user: &Address, token_id: &Address, vault_id: &Address) {
    let client = AnchorVaultContractClient::new(env, vault_id);
    let sac_admin = StellarAssetClient::new(env, token_id);

    sac_admin.mint(admin, &500_0000000);
    sac_admin.mint(user, &100_0000000);
    client.fund_vault(admin, &500_0000000);
    client.settle_deposit(
        &BytesN::from_array(env, &[1_u8; 32]),
        user,
        &50_0000000,
        &1_0000000,
    );
    client.record_withdrawal(
        &BytesN::from_array(env, &[2_u8; 32]),
        user,
        &20_0000000,
        &2_0000000,
    );
}

#[test]
fn test_withdraw_fees_sweeps_accrued_fees_without_touching_principal() {
    let (env, admin, _, user, token_id, vault_id) = setup_env();
    let client = AnchorVaultContractClient::new(&env, &vault_id);
    let token_client = TokenClient::new(&env, &token_id);
    accrue_fees(&env, &admin, &user, &token_id, &vault_id);

    let treasury = Address::generate(&env);
    let balance_before = token_client.balance(&vault_id);
    assert_eq!(client.get_accrued_fees(), 3_0000000);

    let remaining = client.withdraw_fees(&treasury, &1_0000000);
    assert_eq!(remaining, 2_0000000);
    assert_eq!(token_client.balance(&treasury), 1_0000000);
    assert_eq!(token_client.balance(&vault_id), balance_before - 1_0000000);
    assert_eq!(client.get_accrued_fees(), 2_0000000);

    // Lifetime fee total is unchanged; only the unwithdrawn portion shrinks.
    assert_eq!(client.get_stats().total_fees, 3_0000000);

    let remaining = client.withdraw_fees(&treasury, &2_0000000);
    assert_eq!(remaining, 0);
    assert_eq!(token_client.balance(&treasury), 3_0000000);
    assert_eq!(client.get_accrued_fees(), 0);
}

#[test]
fn test_withdraw_fees_rejects_invalid_and_excess_amounts() {
    let (env, admin, _, user, token_id, vault_id) = setup_env();
    let client = AnchorVaultContractClient::new(&env, &vault_id);
    let token_client = TokenClient::new(&env, &token_id);
    accrue_fees(&env, &admin, &user, &token_id, &vault_id);
    let treasury = Address::generate(&env);

    let zero = client.try_withdraw_fees(&treasury, &0);
    assert!(matches!(zero, Err(Ok(VaultError::InvalidAmount))));
    let negative = client.try_withdraw_fees(&treasury, &-1);
    assert!(matches!(negative, Err(Ok(VaultError::InvalidAmount))));

    // The vault holds far more than 3 tokens of principal, but only accrued fees are sweepable.
    let balance_before = token_client.balance(&vault_id);
    let over = client.try_withdraw_fees(&treasury, &3_0000001);
    assert!(matches!(over, Err(Ok(VaultError::InsufficientLiquidity))));
    let principal = client.try_withdraw_fees(&treasury, &balance_before);
    assert!(matches!(principal, Err(Ok(VaultError::InsufficientLiquidity))));

    // Already-swept fees cannot be withdrawn twice.
    client.withdraw_fees(&treasury, &3_0000000);
    let again = client.try_withdraw_fees(&treasury, &1);
    assert!(matches!(again, Err(Ok(VaultError::InsufficientLiquidity))));

    assert_eq!(token_client.balance(&treasury), 3_0000000);
    assert_eq!(token_client.balance(&vault_id), balance_before - 3_0000000);
}

#[test]
fn test_withdraw_fees_rejected_when_token_balance_below_accrued_fees() {
    let (env, admin, operator, user, token_id, vault_id) = setup_env();
    let client = AnchorVaultContractClient::new(&env, &vault_id);
    let sac_admin = StellarAssetClient::new(&env, &token_id);
    let token_client = TokenClient::new(&env, &token_id);
    let _ = operator;

    // Fund 10, pay out 9.5 with a fee of 5 booked: accrued (5) exceeds balance (0.5).
    sac_admin.mint(&admin, &10_0000000);
    client.fund_vault(&admin, &10_0000000);
    client.settle_deposit(
        &BytesN::from_array(&env, &[3_u8; 32]),
        &user,
        &9_5000000,
        &5_0000000,
    );
    assert_eq!(client.get_accrued_fees(), 5_0000000);
    assert_eq!(token_client.balance(&vault_id), 5000000);

    let treasury = Address::generate(&env);
    let res = client.try_withdraw_fees(&treasury, &1_0000000);
    assert!(matches!(res, Err(Ok(VaultError::InsufficientLiquidity))));
    assert_eq!(client.get_accrued_fees(), 5_0000000);
}

#[test]
fn test_withdraw_fees_allowed_while_paused_but_settlements_stay_blocked() {
    let (env, admin, _, user, token_id, vault_id) = setup_env();
    let client = AnchorVaultContractClient::new(&env, &vault_id);
    let token_client = TokenClient::new(&env, &token_id);
    accrue_fees(&env, &admin, &user, &token_id, &vault_id);
    let treasury = Address::generate(&env);

    client.set_paused(&true);
    assert!(client.get_stats().paused);

    // Operational settlement flows are halted...
    let deposit = client.try_settle_deposit(
        &BytesN::from_array(&env, &[8_u8; 32]),
        &user,
        &1_0000000,
        &0,
    );
    assert!(matches!(deposit, Err(Ok(VaultError::ContractPaused))));
    let withdrawal = client.try_record_withdrawal(
        &BytesN::from_array(&env, &[9_u8; 32]),
        &user,
        &2_0000000,
        &1,
    );
    assert!(matches!(withdrawal, Err(Ok(VaultError::ContractPaused))));

    // ...but the admin can still sweep accrued fees.
    let remaining = client.withdraw_fees(&treasury, &3_0000000);
    assert_eq!(remaining, 0);
    assert_eq!(token_client.balance(&treasury), 3_0000000);
    assert!(client.get_stats().paused);
}

#[test]
fn test_withdraw_fees_requires_admin_auth_even_while_paused() {
    let (env, admin, _, user, token_id, vault_id) = setup_env();
    let client = AnchorVaultContractClient::new(&env, &vault_id);
    let token_client = TokenClient::new(&env, &token_id);
    accrue_fees(&env, &admin, &user, &token_id, &vault_id);
    let treasury = Address::generate(&env);
    let attacker = Address::generate(&env);
    let amount = 1_0000000_i128;

    let call_as = |signer: &Address| {
        client
            .mock_auths(&[MockAuth {
                address: signer,
                invoke: &MockAuthInvoke {
                    contract: &vault_id,
                    fn_name: "withdraw_fees",
                    args: (&treasury, amount).into_val(&env),
                    sub_invokes: &[],
                },
            }])
            .try_withdraw_fees(&treasury, &amount)
    };

    // Not paused: a non-admin signer is rejected.
    assert!(call_as(&attacker).is_err());
    // The operator is not the admin either.
    let operator_signer = Address::generate(&env);
    assert!(call_as(&operator_signer).is_err());

    // Paused: a non-admin signer is still rejected.
    client.set_paused(&true);
    assert!(call_as(&attacker).is_err());
    assert_eq!(token_client.balance(&treasury), 0);
    assert_eq!(client.get_accrued_fees(), 3_0000000);

    // The real admin succeeds under the same conditions.
    assert!(call_as(&admin).is_ok());
    assert_eq!(token_client.balance(&treasury), amount);
}

#[test]
fn test_withdraw_fees_requires_initialized_vault() {
    let env = Env::default();
    env.mock_all_auths();
    let vault_id = env.register(AnchorVaultContract, ());
    let client = AnchorVaultContractClient::new(&env, &vault_id);

    let res = client.try_withdraw_fees(&Address::generate(&env), &1);
    assert!(matches!(res, Err(Ok(VaultError::NotInitialized))));
}

#[test]
fn test_uninitialized_vault_rejects_operations_and_queries() {
    let env = Env::default();
    env.mock_all_auths();
    let vault_id = env.register(AnchorVaultContract, ());
    let client = AnchorVaultContractClient::new(&env, &vault_id);

    let account = Address::generate(&env);
    let tx_id = BytesN::from_array(&env, &[10_u8; 32]);

    assert!(matches!(
        client.try_fund_vault(&account, &100_0000000),
        Err(Ok(VaultError::NotInitialized))
    ));
    assert!(matches!(
        client.try_settle_deposit(&tx_id, &account, &100_0000000, &0),
        Err(Ok(VaultError::NotInitialized))
    ));
    assert!(matches!(
        client.try_record_withdrawal(&tx_id, &account, &100_0000000, &0),
        Err(Ok(VaultError::NotInitialized))
    ));
    assert!(matches!(
        client.try_set_paused(&true),
        Err(Ok(VaultError::NotInitialized))
    ));
    assert!(matches!(
        client.try_set_operator(&account),
        Err(Ok(VaultError::NotInitialized))
    ));
    assert!(matches!(
        client.try_get_accrued_fees(),
        Err(Ok(VaultError::NotInitialized))
    ));
    assert!(matches!(
        client.try_get_stats(),
        Err(Ok(VaultError::NotInitialized))
    ));
    assert_eq!(client.get_settlement(&tx_id), None);
}

#[test]
fn test_reinitialize_with_different_addresses_preserves_original_state() {
    let (env, _, _, _, token_id, vault_id) = setup_env();
    let client = AnchorVaultContractClient::new(&env, &vault_id);

    let attacker = Address::generate(&env);
    let other_operator = Address::generate(&env);
    let other_token = Address::generate(&env);

    let second = client.try_initialize(&attacker, &other_operator, &other_token);
    assert!(matches!(second, Err(Ok(VaultError::AlreadyInitialized))));

    let stats = client.get_stats();
    assert_eq!(stats.token, token_id);
    assert!(!stats.paused);
}

#[test]
fn test_invalid_amounts_and_fees_are_rejected_without_state_mutation() {
    let (env, admin, _, user, token_id, vault_id) = setup_env();
    let client = AnchorVaultContractClient::new(&env, &vault_id);
    let sac_admin = StellarAssetClient::new(&env, &token_id);
    let token_client = TokenClient::new(&env, &token_id);

    sac_admin.mint(&admin, &100_0000000);
    sac_admin.mint(&user, &100_0000000);
    client.fund_vault(&admin, &100_0000000);

    // fund_vault rejects zero and negative amounts
    assert!(matches!(
        client.try_fund_vault(&admin, &0),
        Err(Ok(VaultError::InvalidAmount))
    ));
    assert!(matches!(
        client.try_fund_vault(&admin, &-50_0000000),
        Err(Ok(VaultError::InvalidAmount))
    ));

    // settle_deposit rejects zero amount, negative amount, and negative fee
    let tx_dep_zero = BytesN::from_array(&env, &[21_u8; 32]);
    let tx_dep_neg = BytesN::from_array(&env, &[22_u8; 32]);
    let tx_dep_neg_fee = BytesN::from_array(&env, &[23_u8; 32]);
    assert!(matches!(
        client.try_settle_deposit(&tx_dep_zero, &user, &0, &0),
        Err(Ok(VaultError::InvalidAmount))
    ));
    assert!(matches!(
        client.try_settle_deposit(&tx_dep_neg, &user, &-10_0000000, &0),
        Err(Ok(VaultError::InvalidAmount))
    ));
    assert!(matches!(
        client.try_settle_deposit(&tx_dep_neg_fee, &user, &10_0000000, &-1),
        Err(Ok(VaultError::InvalidAmount))
    ));

    // record_withdrawal rejects zero/negative amount, negative fee, and fee >= amount
    let tx_wd_zero = BytesN::from_array(&env, &[24_u8; 32]);
    let tx_wd_neg = BytesN::from_array(&env, &[25_u8; 32]);
    let tx_wd_neg_fee = BytesN::from_array(&env, &[26_u8; 32]);
    let tx_wd_eq_fee = BytesN::from_array(&env, &[27_u8; 32]);
    let tx_wd_gt_fee = BytesN::from_array(&env, &[28_u8; 32]);
    assert!(matches!(
        client.try_record_withdrawal(&tx_wd_zero, &user, &0, &0),
        Err(Ok(VaultError::InvalidAmount))
    ));
    assert!(matches!(
        client.try_record_withdrawal(&tx_wd_neg, &user, &-10_0000000, &0),
        Err(Ok(VaultError::InvalidAmount))
    ));
    assert!(matches!(
        client.try_record_withdrawal(&tx_wd_neg_fee, &user, &10_0000000, &-1),
        Err(Ok(VaultError::InvalidAmount))
    ));
    assert!(matches!(
        client.try_record_withdrawal(&tx_wd_eq_fee, &user, &10_0000000, &10_0000000),
        Err(Ok(VaultError::InvalidAmount))
    ));
    assert!(matches!(
        client.try_record_withdrawal(&tx_wd_gt_fee, &user, &10_0000000, &10_0000001),
        Err(Ok(VaultError::InvalidAmount))
    ));

    // Confirm zero state mutation and no settlement records stored
    assert_eq!(token_client.balance(&vault_id), 100_0000000);
    assert_eq!(token_client.balance(&user), 100_0000000);
    let stats = client.get_stats();
    assert_eq!(stats.vault_balance, 100_0000000);
    assert_eq!(stats.total_deposits, 0);
    assert_eq!(stats.total_withdrawals, 0);
    assert_eq!(stats.total_fees, 0);
    assert_eq!(client.get_accrued_fees(), 0);
    for tx_id in [
        tx_dep_zero,
        tx_dep_neg,
        tx_dep_neg_fee,
        tx_wd_zero,
        tx_wd_neg,
        tx_wd_neg_fee,
        tx_wd_eq_fee,
        tx_wd_gt_fee,
    ] {
        assert_eq!(client.get_settlement(&tx_id), None);
    }
}

#[test]
fn test_insufficient_liquidity_preserves_vault_totals_and_tx_id() {
    let (env, admin, _, user, token_id, vault_id) = setup_env();
    let client = AnchorVaultContractClient::new(&env, &vault_id);
    let sac_admin = StellarAssetClient::new(&env, &token_id);
    let token_client = TokenClient::new(&env, &token_id);

    sac_admin.mint(&admin, &100_0000000);
    client.fund_vault(&admin, &100_0000000);

    let tx_first = BytesN::from_array(&env, &[31_u8; 32]);
    client.settle_deposit(&tx_first, &user, &40_0000000, &1_0000000);

    // Attempt to disburse 1 stroop more than the 60 tokens remaining
    let tx_oversized = BytesN::from_array(&env, &[32_u8; 32]);
    let failed = client.try_settle_deposit(&tx_oversized, &user, &60_0000001, &500000);
    assert!(matches!(failed, Err(Ok(VaultError::InsufficientLiquidity))));

    assert_eq!(token_client.balance(&vault_id), 60_0000000);
    assert_eq!(token_client.balance(&user), 40_0000000);
    let stats = client.get_stats();
    assert_eq!(stats.vault_balance, 60_0000000);
    assert_eq!(stats.total_deposits, 40_0000000);
    assert_eq!(stats.total_fees, 1_0000000);
    assert_eq!(client.get_settlement(&tx_oversized), None);

    // The failed tx_id was not consumed, so an exact 60-token settlement succeeds
    let settled = client.settle_deposit(&tx_oversized, &user, &60_0000000, &0);
    assert_eq!(settled.amount, 60_0000000);
    assert_eq!(token_client.balance(&vault_id), 0);
    assert_eq!(client.get_stats().total_deposits, 100_0000000);
}

#[test]
fn test_cross_kind_duplicate_tx_id_is_rejected() {
    let (env, admin, _, user, token_id, vault_id) = setup_env();
    let client = AnchorVaultContractClient::new(&env, &vault_id);
    let sac_admin = StellarAssetClient::new(&env, &token_id);
    let token_client = TokenClient::new(&env, &token_id);

    sac_admin.mint(&admin, &200_0000000);
    sac_admin.mint(&user, &200_0000000);
    client.fund_vault(&admin, &200_0000000);

    let tx_dep = BytesN::from_array(&env, &[41_u8; 32]);
    client.settle_deposit(&tx_dep, &user, &50_0000000, &1_0000000);
    let replay_as_wd = client.try_record_withdrawal(&tx_dep, &user, &50_0000000, &1_0000000);
    assert!(matches!(replay_as_wd, Err(Ok(VaultError::DuplicateSettlement))));

    let tx_wd = BytesN::from_array(&env, &[43_u8; 32]);
    client.record_withdrawal(&tx_wd, &user, &30_0000000, &2_0000000);
    let replay_as_dep = client.try_settle_deposit(&tx_wd, &user, &30_0000000, &2_0000000);
    assert!(matches!(replay_as_dep, Err(Ok(VaultError::DuplicateSettlement))));

    assert_eq!(token_client.balance(&vault_id), 180_0000000);
    assert_eq!(token_client.balance(&user), 220_0000000);
    let stats = client.get_stats();
    assert_eq!(stats.total_deposits, 50_0000000);
    assert_eq!(stats.total_withdrawals, 30_0000000);
    assert_eq!(stats.total_fees, 3_0000000);
    assert_eq!(
        client.get_settlement(&tx_dep).expect("deposit record").kind,
        SettlementKind::Deposit
    );
    assert_eq!(
        client.get_settlement(&tx_wd).expect("withdrawal record").kind,
        SettlementKind::Withdrawal
    );
}

#[test]
fn test_multi_step_accounting_invariant_across_deposits_withdrawals_and_fee_sweeps() {
    let (env, admin, _, user_a, token_id, vault_id) = setup_env();
    let client = AnchorVaultContractClient::new(&env, &vault_id);
    let sac_admin = StellarAssetClient::new(&env, &token_id);
    let token_client = TokenClient::new(&env, &token_id);

    let user_b = Address::generate(&env);
    let treasury = Address::generate(&env);

    sac_admin.mint(&admin, &750_0000000);
    sac_admin.mint(&user_a, &80_0000000);
    sac_admin.mint(&user_b, &120_0000000);

    // 1. Sequential vault funding
    assert_eq!(client.fund_vault(&admin, &500_0000000), 500_0000000);
    assert_eq!(client.fund_vault(&admin, &250_0000000), 750_0000000);
    let funded_total = 750_0000000_i128;

    // 2. Sequential deposit settlements
    let tx1 = BytesN::from_array(&env, &[51_u8; 32]);
    let tx2 = BytesN::from_array(&env, &[52_u8; 32]);
    client.settle_deposit(&tx1, &user_a, &200_0000000, &2_0000000);
    client.settle_deposit(&tx2, &user_b, &150_0000000, &1_5000000);

    let mid_stats = client.get_stats();
    assert_eq!(mid_stats.vault_balance, 400_0000000);
    assert_eq!(mid_stats.total_deposits, 350_0000000);
    assert_eq!(mid_stats.total_withdrawals, 0);
    assert_eq!(mid_stats.total_fees, 3_5000000);
    assert_eq!(client.get_accrued_fees(), 3_5000000);

    // 3. Sequential withdrawals (replenishing vault liquidity)
    let tx3 = BytesN::from_array(&env, &[53_u8; 32]);
    let tx4 = BytesN::from_array(&env, &[54_u8; 32]);
    client.record_withdrawal(&tx3, &user_a, &80_0000000, &1_0000000);
    client.record_withdrawal(&tx4, &user_b, &120_0000000, &1_5000000);

    let after_wd = client.get_stats();
    assert_eq!(after_wd.vault_balance, 600_0000000);
    assert_eq!(after_wd.total_withdrawals, 200_0000000);
    assert_eq!(after_wd.total_fees, 6_0000000);
    assert_eq!(client.get_accrued_fees(), 6_0000000);

    // 4. Partial and full accrued fee sweeps
    assert_eq!(client.withdraw_fees(&treasury, &2_5000000), 3_5000000);
    assert_eq!(client.withdraw_fees(&treasury, &3_5000000), 0);
    let swept_fees = 6_0000000_i128;
    assert_eq!(token_client.balance(&treasury), swept_fees);
    assert_eq!(client.get_accrued_fees(), 0);
    assert_eq!(token_client.balance(&vault_id), 594_0000000);

    // 5. Full remaining liquidity settlement drains vault cleanly to zero
    let tx5 = BytesN::from_array(&env, &[55_u8; 32]);
    client.settle_deposit(&tx5, &user_a, &594_0000000, &0);

    let final_stats = client.get_stats();
    assert_eq!(final_stats.vault_balance, 0);
    assert_eq!(final_stats.total_deposits, 944_0000000);
    assert_eq!(final_stats.total_withdrawals, 200_0000000);
    assert_eq!(final_stats.total_fees, 6_0000000);
    assert_eq!(
        funded_total - final_stats.total_deposits + final_stats.total_withdrawals - swept_fees,
        final_stats.vault_balance
    );

    // Exact per-account balances and total token supply conservation
    assert_eq!(token_client.balance(&admin), 0);
    assert_eq!(token_client.balance(&user_a), 794_0000000);
    assert_eq!(token_client.balance(&user_b), 150_0000000);
    assert_eq!(token_client.balance(&treasury), 6_0000000);
    assert_eq!(token_client.balance(&vault_id), 0);

    // Every settlement record persists with accurate accounting metadata
    let r1 = client.get_settlement(&tx1).expect("tx1 persisted");
    let r2 = client.get_settlement(&tx2).expect("tx2 persisted");
    let r3 = client.get_settlement(&tx3).expect("tx3 persisted");
    let r4 = client.get_settlement(&tx4).expect("tx4 persisted");
    let r5 = client.get_settlement(&tx5).expect("tx5 persisted");
    assert_eq!((r1.kind, r1.amount, r1.fee), (SettlementKind::Deposit, 200_0000000, 2_0000000));
    assert_eq!((r2.kind, r2.amount, r2.fee), (SettlementKind::Deposit, 150_0000000, 1_5000000));
    assert_eq!((r3.kind, r3.amount, r3.fee), (SettlementKind::Withdrawal, 80_0000000, 1_0000000));
    assert_eq!((r4.kind, r4.amount, r4.fee), (SettlementKind::Withdrawal, 120_0000000, 1_5000000));
    assert_eq!((r5.kind, r5.amount, r5.fee), (SettlementKind::Deposit, 594_0000000, 0));
}

#[test]
fn test_pause_allows_funding_and_unpause_restores_deposit_and_withdrawal_flows() {
    let (env, admin, _, user, token_id, vault_id) = setup_env();
    let client = AnchorVaultContractClient::new(&env, &vault_id);
    let sac_admin = StellarAssetClient::new(&env, &token_id);
    let token_client = TokenClient::new(&env, &token_id);

    sac_admin.mint(&admin, &150_0000000);
    sac_admin.mint(&user, &100_0000000);
    client.fund_vault(&admin, &100_0000000);

    client.set_paused(&true);
    assert!(client.get_stats().paused);

    // Liquidity top-ups remain possible during an emergency pause
    let topped_up = client.fund_vault(&admin, &50_0000000);
    assert_eq!(topped_up, 150_0000000);
    assert!(client.get_stats().paused);

    // Unpausing restores both deposit settlement and withdrawal recording
    client.set_paused(&false);
    assert!(!client.get_stats().paused);

    let tx_dep = BytesN::from_array(&env, &[61_u8; 32]);
    let tx_wd = BytesN::from_array(&env, &[62_u8; 32]);
    let dep = client.settle_deposit(&tx_dep, &user, &40_0000000, &1_0000000);
    let wd = client.record_withdrawal(&tx_wd, &user, &25_0000000, &500000);

    assert_eq!(dep.kind, SettlementKind::Deposit);
    assert_eq!(wd.kind, SettlementKind::Withdrawal);
    assert_eq!(token_client.balance(&vault_id), 135_0000000);
    assert_eq!(token_client.balance(&user), 115_0000000);
    let stats = client.get_stats();
    assert_eq!(stats.total_deposits, 40_0000000);
    assert_eq!(stats.total_withdrawals, 25_0000000);
    assert_eq!(stats.total_fees, 1_0500000);
    assert_eq!(client.get_accrued_fees(), 1_0500000);
}

#[test]
fn test_admin_only_auth_enforced_for_pause_and_operator_rotation() {
    let (env, admin, operator, _, _, vault_id) = setup_env();
    let client = AnchorVaultContractClient::new(&env, &vault_id);
    let attacker = Address::generate(&env);

    let pause_as = |signer: &Address, paused: bool| {
        client
            .mock_auths(&[MockAuth {
                address: signer,
                invoke: &MockAuthInvoke {
                    contract: &vault_id,
                    fn_name: "set_paused",
                    args: soroban_sdk::vec![&env, paused.into_val(&env)],
                    sub_invokes: &[],
                },
            }])
            .try_set_paused(&paused)
    };

    // Neither attacker nor operator may pause
    assert!(pause_as(&attacker, true).is_err());
    assert!(pause_as(&operator, true).is_err());
    assert!(!client.get_stats().paused);

    // Admin may pause; non-admins may not unpause; admin may unpause
    assert!(pause_as(&admin, true).is_ok());
    assert!(client.get_stats().paused);
    assert!(pause_as(&attacker, false).is_err());
    assert!(pause_as(&operator, false).is_err());
    assert!(client.get_stats().paused);
    assert!(pause_as(&admin, false).is_ok());
    assert!(!client.get_stats().paused);

    // Operator rotation requires admin auth
    let new_operator = Address::generate(&env);
    let rotate_as = |signer: &Address| {
        client
            .mock_auths(&[MockAuth {
                address: signer,
                invoke: &MockAuthInvoke {
                    contract: &vault_id,
                    fn_name: "set_operator",
                    args: soroban_sdk::vec![&env, new_operator.clone().into_val(&env)],
                    sub_invokes: &[],
                },
            }])
            .try_set_operator(&new_operator)
    };

    assert!(rotate_as(&attacker).is_err());
    assert!(rotate_as(&operator).is_err());
    assert!(rotate_as(&admin).is_ok());
}

#[test]
fn test_settle_deposit_requires_active_operator_and_revokes_previous_operator() {
    let (env, admin, operator, user, token_id, vault_id) = setup_env();
    let client = AnchorVaultContractClient::new(&env, &vault_id);
    let sac_admin = StellarAssetClient::new(&env, &token_id);
    let token_client = TokenClient::new(&env, &token_id);

    sac_admin.mint(&admin, &200_0000000);
    client.fund_vault(&admin, &200_0000000);

    let attacker = Address::generate(&env);
    let settle_as = |signer: &Address, tx_id: &BytesN<32>, amount: i128| {
        client
            .mock_auths(&[MockAuth {
                address: signer,
                invoke: &MockAuthInvoke {
                    contract: &vault_id,
                    fn_name: "settle_deposit",
                    args: (tx_id.clone(), user.clone(), amount, 0_i128).into_val(&env),
                    sub_invokes: &[],
                },
            }])
            .try_settle_deposit(tx_id, &user, &amount, &0_i128)
    };

    // Unauthorized signers (including admin) cannot settle deposits
    let tx1 = BytesN::from_array(&env, &[71_u8; 32]);
    assert!(settle_as(&attacker, &tx1, 25_0000000).is_err());
    assert!(settle_as(&admin, &tx1, 25_0000000).is_err());
    assert_eq!(token_client.balance(&user), 0);

    // Initial operator succeeds
    assert!(settle_as(&operator, &tx1, 25_0000000).is_ok());
    assert_eq!(token_client.balance(&user), 25_0000000);

    // Rotate operator and confirm previous operator is immediately revoked
    let rotated_operator = Address::generate(&env);
    client.set_operator(&rotated_operator);

    let tx2 = BytesN::from_array(&env, &[72_u8; 32]);
    assert!(settle_as(&operator, &tx2, 25_0000000).is_err());
    assert_eq!(token_client.balance(&user), 25_0000000);
    assert_eq!(client.get_settlement(&tx2), None);

    // Rotated operator succeeds
    assert!(settle_as(&rotated_operator, &tx2, 25_0000000).is_ok());
    assert_eq!(token_client.balance(&user), 50_0000000);
    assert_eq!(token_client.balance(&vault_id), 150_0000000);
}

fn event_data(env: &Env, entries: &[(Symbol, Val)]) -> Val {
    let mut data: Map<Symbol, Val> = Map::new(env);
    for (key, value) in entries {
        data.set(key.clone(), *value);
    }
    data.into_val(env)
}

fn assert_single_vault_event(
    env: &Env,
    vault_id: &Address,
    expected_topics: Vec<Val>,
    expected_data: Val,
) {
    let expected: Vec<(Address, Vec<Val>, Val)> =
        soroban_sdk::vec![env, (vault_id.clone(), expected_topics, expected_data)];
    assert_eq!(env.events().all().filter_by_contract(vault_id), expected);
}

fn assert_no_vault_events(env: &Env, vault_id: &Address) {
    let empty: Vec<(Address, Vec<Val>, Val)> = soroban_sdk::vec![env];
    assert_eq!(env.events().all().filter_by_contract(vault_id), empty);
}

#[test]
fn test_lifecycle_operations_emit_expected_vault_events() {
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let operator = Address::generate(&env);
    let user = Address::generate(&env);
    let treasury = Address::generate(&env);
    let token_admin = Address::generate(&env);

    let sac = env.register_stellar_asset_contract_v2(token_admin);
    let token_id = sac.address();
    let sac_admin = StellarAssetClient::new(&env, &token_id);

    let vault_id = env.register(AnchorVaultContract, ());
    let client = AnchorVaultContractClient::new(&env, &vault_id);

    // 1. initialize -> ["vault", "init"]
    client.initialize(&admin, &operator, &token_id);
    assert_single_vault_event(
        &env,
        &vault_id,
        soroban_sdk::vec![
            &env,
            Symbol::new(&env, "vault").into_val(&env),
            Symbol::new(&env, "init").into_val(&env),
        ],
        event_data(
            &env,
            &[
                (Symbol::new(&env, "admin"), admin.into_val(&env)),
                (Symbol::new(&env, "operator"), operator.into_val(&env)),
                (Symbol::new(&env, "token"), token_id.into_val(&env)),
            ],
        ),
    );

    sac_admin.mint(&admin, &500_0000000);
    sac_admin.mint(&user, &200_0000000);

    // 2. fund_vault -> ["vault", "funded", from] (filters out SAC transfer event)
    let balance = client.fund_vault(&admin, &500_0000000);
    assert_eq!(balance, 500_0000000);
    assert_single_vault_event(
        &env,
        &vault_id,
        soroban_sdk::vec![
            &env,
            Symbol::new(&env, "vault").into_val(&env),
            Symbol::new(&env, "funded").into_val(&env),
            admin.into_val(&env),
        ],
        event_data(
            &env,
            &[(Symbol::new(&env, "amount"), 500_0000000_i128.into_val(&env))],
        ),
    );

    // 3. settle_deposit -> ["vault", "deposit", tx_id]
    let dep_tx_id = BytesN::from_array(&env, &[81_u8; 32]);
    client.settle_deposit(&dep_tx_id, &user, &150_0000000, &2_0000000);
    assert_single_vault_event(
        &env,
        &vault_id,
        soroban_sdk::vec![
            &env,
            Symbol::new(&env, "vault").into_val(&env),
            Symbol::new(&env, "deposit").into_val(&env),
            dep_tx_id.into_val(&env),
        ],
        event_data(
            &env,
            &[
                (Symbol::new(&env, "recipient"), user.into_val(&env)),
                (Symbol::new(&env, "amount"), 150_0000000_i128.into_val(&env)),
                (Symbol::new(&env, "fee"), 2_0000000_i128.into_val(&env)),
            ],
        ),
    );

    // 4. record_withdrawal -> ["vault", "withdraw", tx_id]
    let wd_tx_id = BytesN::from_array(&env, &[82_u8; 32]);
    client.record_withdrawal(&wd_tx_id, &user, &80_0000000, &3_0000000);
    assert_single_vault_event(
        &env,
        &vault_id,
        soroban_sdk::vec![
            &env,
            Symbol::new(&env, "vault").into_val(&env),
            Symbol::new(&env, "withdraw").into_val(&env),
            wd_tx_id.into_val(&env),
        ],
        event_data(
            &env,
            &[
                (Symbol::new(&env, "sender"), user.into_val(&env)),
                (Symbol::new(&env, "amount"), 80_0000000_i128.into_val(&env)),
                (Symbol::new(&env, "fee"), 3_0000000_i128.into_val(&env)),
            ],
        ),
    );

    // 5. withdraw_fees -> ["vault", "fees", recipient] (5 accrued - 2 swept = 3 remaining)
    let remaining_fees = client.withdraw_fees(&treasury, &2_0000000);
    assert_eq!(remaining_fees, 3_0000000);
    assert_single_vault_event(
        &env,
        &vault_id,
        soroban_sdk::vec![
            &env,
            Symbol::new(&env, "vault").into_val(&env),
            Symbol::new(&env, "fees").into_val(&env),
            treasury.into_val(&env),
        ],
        event_data(
            &env,
            &[
                (Symbol::new(&env, "amount"), 2_0000000_i128.into_val(&env)),
                (
                    Symbol::new(&env, "remaining_fees"),
                    3_0000000_i128.into_val(&env),
                ),
            ],
        ),
    );

    // 6. set_operator (distinct new address) -> ["vault", "operator"]
    let new_operator = Address::generate(&env);
    client.set_operator(&new_operator);
    assert_single_vault_event(
        &env,
        &vault_id,
        soroban_sdk::vec![
            &env,
            Symbol::new(&env, "vault").into_val(&env),
            Symbol::new(&env, "operator").into_val(&env),
        ],
        event_data(
            &env,
            &[(
                Symbol::new(&env, "new_operator"),
                new_operator.into_val(&env),
            )],
        ),
    );

    // 7. set_paused(true) & set_paused(false) -> ["vault", "paused"]
    client.set_paused(&true);
    assert_single_vault_event(
        &env,
        &vault_id,
        soroban_sdk::vec![
            &env,
            Symbol::new(&env, "vault").into_val(&env),
            Symbol::new(&env, "paused").into_val(&env),
        ],
        event_data(&env, &[(Symbol::new(&env, "paused"), true.into_val(&env))]),
    );

    client.set_paused(&false);
    assert_single_vault_event(
        &env,
        &vault_id,
        soroban_sdk::vec![
            &env,
            Symbol::new(&env, "vault").into_val(&env),
            Symbol::new(&env, "paused").into_val(&env),
        ],
        event_data(&env, &[(Symbol::new(&env, "paused"), false.into_val(&env))]),
    );
}

#[test]
fn test_rejected_calls_do_not_emit_vault_events() {
    let (env, admin, operator, user, token_id, vault_id) = setup_env();
    let client = AnchorVaultContractClient::new(&env, &vault_id);
    let sac_admin = StellarAssetClient::new(&env, &token_id);

    sac_admin.mint(&admin, &100_0000000);
    sac_admin.mint(&user, &100_0000000);
    client.fund_vault(&admin, &100_0000000);

    // Invalid funding amounts emit no vault events
    assert!(matches!(
        client.try_fund_vault(&admin, &0),
        Err(Ok(VaultError::InvalidAmount))
    ));
    assert_no_vault_events(&env, &vault_id);

    assert!(matches!(
        client.try_fund_vault(&admin, &-10_0000000),
        Err(Ok(VaultError::InvalidAmount))
    ));
    assert_no_vault_events(&env, &vault_id);

    // Invalid and oversized deposit settlements emit no vault events
    let tx_zero = BytesN::from_array(&env, &[91_u8; 32]);
    assert!(matches!(
        client.try_settle_deposit(&tx_zero, &user, &0, &0),
        Err(Ok(VaultError::InvalidAmount))
    ));
    assert_no_vault_events(&env, &vault_id);

    let tx_over = BytesN::from_array(&env, &[92_u8; 32]);
    assert!(matches!(
        client.try_settle_deposit(&tx_over, &user, &100_0000001, &0),
        Err(Ok(VaultError::InsufficientLiquidity))
    ));
    assert_no_vault_events(&env, &vault_id);

    // Invalid withdrawal amounts/fees emit no vault events
    let tx_wd_bad = BytesN::from_array(&env, &[93_u8; 32]);
    assert!(matches!(
        client.try_record_withdrawal(&tx_wd_bad, &user, &0, &0),
        Err(Ok(VaultError::InvalidAmount))
    ));
    assert_no_vault_events(&env, &vault_id);

    assert!(matches!(
        client.try_record_withdrawal(&tx_wd_bad, &user, &10_0000000, &10_0000000),
        Err(Ok(VaultError::InvalidAmount))
    ));
    assert_no_vault_events(&env, &vault_id);

    // Invalid and excess fee withdrawals emit no vault events
    let treasury = Address::generate(&env);
    assert!(matches!(
        client.try_withdraw_fees(&treasury, &0),
        Err(Ok(VaultError::InvalidAmount))
    ));
    assert_no_vault_events(&env, &vault_id);

    assert!(matches!(
        client.try_withdraw_fees(&treasury, &1_0000000),
        Err(Ok(VaultError::InsufficientLiquidity))
    ));
    assert_no_vault_events(&env, &vault_id);

    // Duplicate settlement attempt emits no vault event
    let tx_dup = BytesN::from_array(&env, &[94_u8; 32]);
    client.settle_deposit(&tx_dup, &user, &25_0000000, &1_0000000);
    assert!(matches!(
        client.try_settle_deposit(&tx_dup, &user, &25_0000000, &1_0000000),
        Err(Ok(VaultError::DuplicateSettlement))
    ));
    assert_no_vault_events(&env, &vault_id);

    // Re-initialization attempt emits no vault event
    assert!(matches!(
        client.try_initialize(&admin, &operator, &token_id),
        Err(Ok(VaultError::AlreadyInitialized))
    ));
    assert_no_vault_events(&env, &vault_id);
}
