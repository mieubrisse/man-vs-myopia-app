import React, { useCallback, useEffect, useState } from 'react';
import './ApiKeysPage.css';
import { HomeLinkButton } from '../components/buttons/HomeLinkButton.tsx';
import Button from '../components/buttons/Button.tsx';
import Card from '../components/layout/Card.tsx';
import PageLayout from '../components/layout/PageLayout.tsx';
import { ApiKeyStorage, type ApiKeyListing } from '../lib/ApiKeyStorage.ts';

const formatCreated = (timestamp: number): string =>
  timestamp > 0 ? new Date(timestamp).toLocaleString() : 'unknown';

const ApiKeysPage: React.FC = () => {
  const [keys, setKeys] = useState<ApiKeyListing[]>([]);
  const [newKeyName, setNewKeyName] = useState('');
  // Held only in memory until the user leaves the page; never logged or stored.
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [isCopied, setIsCopied] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState('');

  const refreshKeys = useCallback(async () => {
    try {
      setKeys(await ApiKeyStorage.listKeys());
    } catch {
      setError('Failed to load API keys. Please try again later.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshKeys();
  }, [refreshKeys]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newKeyName.trim();
    if (!name) {
      setError('Please name the key after whoever will use it');
      return;
    }
    setError('');
    setIsCreating(true);
    setIsCopied(false);
    try {
      setRevealedKey(await ApiKeyStorage.createReadOnlyKey(name));
      setNewKeyName('');
      await refreshKeys();
    } catch {
      // The error may carry request details; say only that it failed.
      setError('Failed to create the API key. Please try again later.');
    } finally {
      setIsCreating(false);
    }
  };

  const handleCopy = async () => {
    if (revealedKey === null) return;
    try {
      await navigator.clipboard.writeText(revealedKey);
      setIsCopied(true);
    } catch {
      setError('Copying failed; select the key and copy it by hand.');
    }
  };

  const handleRevoke = async (key: ApiKeyListing) => {
    if (!window.confirm(`Revoke "${key.name}"? Anything using it loses access immediately.`)) {
      return;
    }
    setError('');
    try {
      await ApiKeyStorage.revokeKey(key.principalUid);
      await refreshKeys();
    } catch {
      setError('Failed to revoke the API key. Please try again later.');
    }
  };

  return (
    <PageLayout>
      <HomeLinkButton />

      <Card className="api-keys-container">
        <h1>API Keys</h1>
        <p className="api-keys-description">
          A read-only key lets a program read your test results, and nothing else: it cannot change
          or delete anything. Revoking a key cuts it off at once.
        </p>

        <section className="api-keys-section">
          <h2>Create a read-only key</h2>
          <form onSubmit={handleCreate} className="api-keys-form">
            <label htmlFor="api-key-name">Name</label>
            <input
              id="api-key-name"
              type="text"
              value={newKeyName}
              onChange={e => setNewKeyName(e.target.value)}
              placeholder="e.g., Claude on my server"
              className="api-keys-input"
            />
            <Button type="submit" variant="primary" size="medium" isLoading={isCreating}>
              Create key
            </Button>
          </form>

          {revealedKey !== null && (
            <div className="api-keys-revealed" role="status">
              <p>
                <strong>Copy this key now.</strong> It is shown only once; if you lose it, revoke it
                and create another.
              </p>
              <code className="api-keys-revealed-value">{revealedKey}</code>
              <div className="api-keys-revealed-actions">
                <Button onClick={handleCopy} variant="secondary" size="small">
                  {isCopied ? 'Copied' : 'Copy'}
                </Button>
                <Button onClick={() => setRevealedKey(null)} variant="neutral" size="small">
                  Done
                </Button>
              </div>
            </div>
          )}

          {error && <div className="error-message">{error}</div>}
        </section>

        <section className="api-keys-section">
          <h2>Your keys</h2>
          {isLoading ? (
            <p>Loading keys...</p>
          ) : keys.length === 0 ? (
            <p>No API keys yet.</p>
          ) : (
            <ul className="api-keys-list">
              {keys.map(key => (
                <li key={key.principalUid} className="api-keys-item">
                  <div>
                    <h3>{key.name}</h3>
                    <p>
                      {key.scopes.includes('read') ? 'Read-only' : 'No access'} · created{' '}
                      {formatCreated(key.createdTimestamp)}
                    </p>
                  </div>
                  <Button onClick={() => handleRevoke(key)} variant="danger" size="small">
                    Revoke
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </Card>
    </PageLayout>
  );
};

export default ApiKeysPage;
